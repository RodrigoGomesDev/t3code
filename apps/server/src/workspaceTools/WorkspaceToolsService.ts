import {
  type DatabaseQueryResult,
  type DatabaseSchemaResult,
  type ProjectId,
  type WorkspaceAgent,
  type WorkspaceDatabase,
  type WorkspaceDiscovery,
  type WorkspaceEnvironment,
  type WorkspaceFolderGroup,
  type WorkspaceLabels,
  type WorkspaceQueryInput,
  type WorkspaceRepo,
  type WorkspaceRepoKind,
  WorkspaceToolsError,
  type WorkspaceDatabaseRef,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import type * as Digest from "effect/crypto/Digest";
import type * as Mac from "effect/crypto/Mac";
import type { HttpClient } from "effect/http";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import { readDatabaseSchema, runDatabaseQuery } from "../database/DatabaseService.ts";
import * as ProjectService from "../project/ProjectService.ts";
import { getSecretString } from "./awsSecretsManager.ts";
import { awsLogsSettingsOf } from "./cloudWatchLogs.logic.ts";
import { parseDotenv } from "./parseDotenv.ts";

export class WorkspaceToolsService extends Context.Service<
  WorkspaceToolsService,
  {
    readonly discover: (
      projectId: ProjectId,
    ) => Effect.Effect<WorkspaceDiscovery, WorkspaceToolsError>;
    readonly labels: (projectId: ProjectId) => Effect.Effect<WorkspaceLabels, WorkspaceToolsError>;
    readonly query: (
      input: WorkspaceQueryInput,
    ) => Effect.Effect<DatabaseQueryResult, WorkspaceToolsError>;
    readonly schema: (
      ref: WorkspaceDatabaseRef,
    ) => Effect.Effect<DatabaseSchemaResult, WorkspaceToolsError>;
  }
>()("t3/workspaceTools/WorkspaceToolsService") {}

const IGNORED_ENV_SUFFIXES = new Set(["example", "sample", "template", "test", "dist"]);

/** Production-like environments never run writes. */
export const isReadOnlyEnvironment = (name: string) => /prod/i.test(name);

const envName = (file: string) => (file === ".env" ? "local" : file.slice(".env.".length));

const pick = (env: Readonly<Record<string, string>>, ...names: ReadonlyArray<string>) =>
  names.map((name) => env[name]).find((value) => value !== undefined && value !== "");

type DatabaseSpec = WorkspaceDatabase & {
  readonly resolve: () => Effect.Effect<string, WorkspaceToolsError>;
};

export const databaseUrlFromFields = (fields: Readonly<Record<string, string | undefined>>) => {
  const host = fields.host;
  const name = fields.name;
  if (!host || !name) return undefined;
  const user = fields.user ? encodeURIComponent(fields.user) : "";
  const password = fields.password ? `:${encodeURIComponent(fields.password)}` : "";
  const auth = user ? `${user}${password}@` : "";
  return `postgres://${auth}${host}:${fields.port ?? "5432"}/${encodeURIComponent(name)}`;
};

const fieldsOf = (env: Readonly<Record<string, string>>) => ({
  host: pick(env, "DATABASE_HOST", "DB_HOST", "POSTGRES_HOST", "PGHOST"),
  name: pick(env, "DATABASE_NAME", "DB_NAME", "POSTGRES_DB", "PGDATABASE"),
  user: pick(env, "DATABASE_USERNAME", "DATABASE_USER", "DB_USER", "POSTGRES_USER", "PGUSER"),
  password: pick(env, "DATABASE_PASSWORD", "DB_PASSWORD", "POSTGRES_PASSWORD", "PGPASSWORD"),
  port: pick(env, "DATABASE_PORT", "DB_PORT", "POSTGRES_PORT", "PGPORT"),
});

const urlFromSecret = (secret: string) => {
  const trimmed = secret.trim();
  if (/^postgres(ql)?:\/\//.test(trimmed)) return trimmed;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (typeof parsed !== "object" || parsed === null) return undefined;
    const values = Object.fromEntries(
      Object.entries(parsed).map(([key, value]) => [key, String(value)]),
    );
    return (
      pick(values, "DATABASE_URL", "POSTGRES_URL", "DB_URL") ??
      databaseUrlFromFields({
        ...fieldsOf(values),
        host: fieldsOf(values).host ?? pick(values, "host"),
        name: fieldsOf(values).name ?? pick(values, "dbname", "database"),
        user: fieldsOf(values).user ?? pick(values, "username", "user"),
        password: fieldsOf(values).password ?? pick(values, "password"),
        port: fieldsOf(values).port ?? pick(values, "port"),
      })
    );
  } catch {
    return undefined;
  }
};

const API_URL_NAME = /(?:^|_)(?:API|BACKEND|SERVER|GATEWAY)(?:_BASE)?_(?:URL|URI|HOST)$/;

/**
 * API addresses an env file sets. Only plain http(s) URLs without credentials: these are shown to
 * the client, unlike database settings.
 */
export const apiUrlsOf = (repo: string, env: Readonly<Record<string, string>>) =>
  Object.entries(env)
    .filter(([name, value]) => API_URL_NAME.test(name) && /^https?:\/\/[^\s@]+$/.test(value))
    .map(([name, url]) => ({ repo, name, url: url.replace(/\/+$/, "") }));

/** Folder at a project's root with Kov's own files: `agents/*.md` and `env/<environment>.env`. */
export const KOV_FOLDER = ".kov";

const MAX_LABELS = 200;
const MAX_LABEL_LENGTH = 80;

const MAX_GROUPS = 30;

const labelPath = (key: string) => {
  const path = key.trim().replace(/^\.\//, "").replace(/\/+$/, "");
  return path === "" || path.startsWith("/") || path.includes("..") ? null : path;
};

const labelMap = (value: unknown): Record<string, string> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const labels: Record<string, string> = {};
  for (const [key, label] of Object.entries(value).slice(0, MAX_LABELS)) {
    const path = labelPath(key);
    if (path === null || typeof label !== "string") continue;
    const text = label.trim().slice(0, MAX_LABEL_LENGTH);
    if (text !== "") labels[path] = text;
  }
  return labels;
};

const folderGroups = (value: unknown): WorkspaceFolderGroup[] => {
  if (!Array.isArray(value)) return [];
  const groups: WorkspaceFolderGroup[] = [];
  for (const item of value.slice(0, MAX_GROUPS)) {
    if (typeof item !== "object" || item === null) continue;
    const { name, folders } = item as { name?: unknown; folders?: unknown };
    if (typeof name !== "string" || name.trim() === "" || !Array.isArray(folders)) continue;
    const names = folders
      .filter((folder): folder is string => typeof folder === "string")
      .map(labelPath)
      .filter((folder): folder is string => folder !== null && !folder.includes("/"));
    groups.push({ name: name.trim().slice(0, MAX_LABEL_LENGTH), folders: names });
  }
  return groups;
};

/**
 * The project's `.kov/labels.json`: either a plain map of relative folder paths to friendly
 * names, or `{ "labels": {...}, "groups": [{ "name", "folders" }] }` to also put top-level
 * folders under sections. Anything that is not a short string for a plain relative path is
 * dropped, and a broken file means no labels.
 */
export const parseLabelsFile = (text: string): WorkspaceLabels => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { labels: {}, groups: [] };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { labels: {}, groups: [] };
  }
  const record = parsed as Record<string, unknown>;
  const structured = "labels" in record || "groups" in record;
  return structured
    ? { labels: labelMap(record.labels), groups: folderGroups(record.groups) }
    : { labels: labelMap(record), groups: [] };
};

export const parseLabels = (text: string): Record<string, string> => parseLabelsFile(text).labels;

/**
 * Name and description of an agent briefing: from `name:`/`description:` front matter, else the
 * first heading and the first paragraph line after it.
 */
export const parseAgentBriefing = (id: string, text: string) => {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const meta = new Map<string, string>();
  let body = lines;
  if (lines[0]?.trim() === "---") {
    const end = lines.findIndex((line, index) => index > 0 && line.trim() === "---");
    if (end > 0) {
      for (const line of lines.slice(1, end)) {
        const match = /^([A-Za-z_]+):\s*(.*)$/.exec(line);
        if (match?.[1] && match[2] !== undefined) {
          meta.set(match[1].toLowerCase(), match[2].trim().replace(/^["']|["']$/g, ""));
        }
      }
      body = lines.slice(end + 1);
    }
  }
  const headingIndex = body.findIndex((line) => /^#\s+\S/.test(line));
  const heading = headingIndex === -1 ? undefined : body[headingIndex]?.replace(/^#\s+/, "").trim();
  const paragraph = body
    .slice(headingIndex + 1)
    .map((line) => line.trim())
    .find((line) => line !== "" && !line.startsWith("#") && !line.startsWith("---"));
  const description = meta.get("description") ?? paragraph ?? "";
  return {
    name: meta.get("name") || heading || id,
    description: description.length > 200 ? `${description.slice(0, 199)}…` : description,
  };
};

/**
 * Databases a project-level env file lists, one per Postgres URL variable whose name mentions
 * `DATABASE_URL`: `PORTAL_DATABASE_URL` and `DATABASE_URL_PORTAL` are both labeled `portal`.
 */
export const projectDatabaseLabel = (variable: string) =>
  variable
    .replace(/DATABASE_URL/i, "")
    .split(/_+/)
    .filter((part) => part !== "")
    .join("-")
    .toLowerCase() || "database";

/** The one project read this service needs: its workspace root. */
type GetProjectShell = ProjectService.ProjectService["Service"]["getShell"];

const makeWith = Effect.fn("WorkspaceToolsService.make")(function* (getShell: GetProjectShell) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  // Captured so resolving an AWS secret can sign and send its request later.
  const context = yield* Effect.context<Digest.Digest | Mac.Mac | HttpClient.HttpClient>();

  const fail = (message: string) => new WorkspaceToolsError({ message });

  const readText = (file: string) => fs.readFileString(file).pipe(Effect.option);

  // A loose file beside the repos (a README, notes) makes `<file>/.git` fail with ENOTDIR rather
  // than "missing", so any failure counts as absent.
  const exists = (file: string) => fs.exists(file).pipe(Effect.orElseSucceed(() => false));

  const projectRoot = (projectId: ProjectId) =>
    getShell(projectId).pipe(
      Effect.mapError(() => fail("Could not read the project.")),
      Effect.flatMap(
        Option.match({
          onNone: () => Effect.fail(fail("Project not found.")),
          onSome: (project) => Effect.succeed(project.workspaceRoot),
        }),
      ),
    );

  const repoDirectories = Effect.fn("WorkspaceTools.repoDirectories")(function* (root: string) {
    if (yield* exists(path.join(root, ".git"))) return [root];
    const entries = yield* fs.readDirectory(root).pipe(Effect.orElseSucceed(() => []));
    const repos: string[] = [];
    for (const entry of entries.toSorted()) {
      if (entry.startsWith(".") || entry.startsWith("_") || entry === "node_modules") continue;
      const dir = path.join(root, entry);
      if (yield* exists(path.join(dir, ".git"))) repos.push(dir);
    }
    return repos;
  });

  /** The path passed to Nest's `SwaggerModule.setup`, found by a bounded walk of the sources. */
  const findSwaggerSetup = Effect.fn("WorkspaceTools.findSwaggerSetup")(function* (dir: string) {
    const pending: Array<{ dir: string; depth: number }> = [{ dir, depth: 0 }];
    let visited = 0;
    while (pending.length > 0 && visited < 1500) {
      const current = pending.shift();
      if (current === undefined) break;
      const entries = yield* fs.readDirectory(current.dir).pipe(Effect.orElseSucceed(() => []));
      for (const entry of entries) {
        if (entry.startsWith(".") || entry === "node_modules" || entry === "dist") continue;
        const full = path.join(current.dir, entry);
        if (entry.endsWith(".ts")) {
          visited += 1;
          const text = yield* readText(full);
          const match = Option.isSome(text)
            ? /SwaggerModule\.setup\(\s*['"`]([^'"`]+)['"`]/.exec(text.value)
            : null;
          if (match?.[1] !== undefined) return match[1];
        } else if (current.depth < 6 && !entry.includes(".")) {
          pending.push({ dir: full, depth: current.depth + 1 });
        }
      }
    }
    return undefined;
  });

  const repoInfo = Effect.fn("WorkspaceTools.repoInfo")(function* (dir: string) {
    const name = path.basename(dir);
    const pkgText = yield* readText(path.join(dir, "package.json"));
    const pyText = Option.orElse(yield* readText(path.join(dir, "pyproject.toml")), () =>
      Option.none(),
    );
    const reqText = yield* readText(path.join(dir, "requirements.txt"));
    const env = parseDotenv(Option.getOrElse(yield* readText(path.join(dir, ".env")), () => ""));
    let kind: WorkspaceRepoKind = "other";
    let port: string | undefined = pick(env, "PORT", "APP_PORT");
    let openApiPath: string | null = null;
    if (Option.isSome(pkgText)) {
      const text = pkgText.value;
      kind = text.includes('"@nestjs/core"')
        ? "nestjs"
        : text.includes('"next"')
          ? "nextjs"
          : "node";
      port ??= /next dev[^"]*?(?:-p|--port)\s+(\d+)/.exec(text)?.[1];
      if (kind === "nestjs") {
        port ??= "3000";
        const setup = yield* findSwaggerSetup(dir);
        openApiPath =
          setup === undefined ? "/api-json" : `/${setup.replace(/^\/+|\/+$/g, "")}-json`;
      }
      if (kind === "nextjs") port ??= "3000";
    } else if (Option.isSome(pyText) || Option.isSome(reqText)) {
      const text = `${Option.getOrElse(pyText, () => "")}\n${Option.getOrElse(reqText, () => "")}`;
      kind = /fastapi/i.test(text) ? "fastapi" : "python";
      if (kind === "fastapi") {
        port ??= "8000";
        openApiPath = "/openapi.json";
      }
    }
    const repo: WorkspaceRepo = {
      name,
      kind,
      localUrl:
        port === undefined || kind === "other" || kind === "python"
          ? null
          : `http://localhost:${port}`,
      openApiPath,
    };
    return repo;
  });

  /**
   * A monorepo root (`apps/<name>/package.json` next to a root that is no server itself) is listed
   * as its server apps, named `<repo>/<app>`, so an API inside it gets its routes and contract.
   */
  const withWorkspaceApps = Effect.fn("WorkspaceTools.withWorkspaceApps")(function* (dir: string) {
    const root = yield* repoInfo(dir);
    if (root.kind !== "node" && root.kind !== "other") return [root];
    const appsDir = path.join(dir, "apps");
    const entries = yield* fs.readDirectory(appsDir).pipe(Effect.orElseSucceed(() => []));
    const apps: WorkspaceRepo[] = [];
    for (const entry of entries.toSorted()) {
      if (entry.startsWith(".")) continue;
      const appDir = path.join(appsDir, entry);
      if (!(yield* exists(path.join(appDir, "package.json")))) continue;
      const app = yield* repoInfo(appDir);
      if (app.kind === "nestjs" || app.kind === "fastapi" || app.kind === "nextjs") {
        apps.push({ ...app, name: `${root.name}/${entry}` });
      }
    }
    return apps.length > 0 ? apps : [root];
  });

  /** Every environment file of every repo, parsed, keyed by environment name. */
  const environmentFiles = Effect.fn("WorkspaceTools.environmentFiles")(function* (
    repos: ReadonlyArray<string>,
  ) {
    const byEnv = new Map<string, Array<{ repo: string; env: Record<string, string> }>>();
    for (const dir of repos) {
      const files = yield* fs.readDirectory(dir).pipe(Effect.orElseSucceed(() => []));
      for (const file of files.toSorted()) {
        if (file !== ".env" && !file.startsWith(".env.")) continue;
        const name = envName(file);
        if (IGNORED_ENV_SUFFIXES.has(name) || (name.endsWith(".local") && name !== "local"))
          continue;
        const text = yield* readText(path.join(dir, file));
        if (Option.isNone(text)) continue;
        const list = byEnv.get(name) ?? [];
        list.push({ repo: path.basename(dir), env: parseDotenv(text.value) });
        byEnv.set(name, list);
      }
    }
    return byEnv;
  });

  const projectDatabasesOf = (env: Readonly<Record<string, string>>): DatabaseSpec[] =>
    Object.entries(env)
      .filter(([name, value]) => /DATABASE_URL/i.test(name) && /^postgres(ql)?:\/\//.test(value))
      .map(([name, url]) => {
        const label = projectDatabaseLabel(name);
        return {
          id: `${KOV_FOLDER}:${name}`,
          repo: label,
          label,
          source: "env-url" as const,
          resolve: () => Effect.succeed(url),
        };
      });

  /** `.kov/env/<environment>.env` files at the project root, parsed, by environment name. */
  const projectEnvironmentFiles = Effect.fn("WorkspaceTools.projectEnvironmentFiles")(function* (
    root: string,
  ) {
    const dir = path.join(root, KOV_FOLDER, "env");
    const files = yield* fs.readDirectory(dir).pipe(Effect.orElseSucceed(() => []));
    const byEnv = new Map<string, Record<string, string>>();
    for (const file of files.toSorted()) {
      if (!file.endsWith(".env") || file.startsWith(".")) continue;
      const text = yield* readText(path.join(dir, file));
      if (Option.isSome(text)) byEnv.set(file.slice(0, -".env".length), parseDotenv(text.value));
    }
    return byEnv;
  });

  /** Agent briefings in `.kov/agents/*.md`, sorted by file name. */
  const labelsFileOf = (root: string) =>
    readText(path.join(root, KOV_FOLDER, "labels.json")).pipe(
      Effect.map((text): WorkspaceLabels =>
        Option.isSome(text) ? parseLabelsFile(text.value) : { labels: {}, groups: [] },
      ),
    );
  const labelsOf = (root: string) => labelsFileOf(root).pipe(Effect.map((file) => file.labels));

  const labels = Effect.fn("WorkspaceTools.labels")(function* (projectId: ProjectId) {
    return yield* labelsFileOf(yield* projectRoot(projectId));
  });

  const agentsOf = Effect.fn("WorkspaceTools.agentsOf")(function* (root: string) {
    const dir = path.join(root, KOV_FOLDER, "agents");
    const files = yield* fs.readDirectory(dir).pipe(Effect.orElseSucceed(() => []));
    const agents: WorkspaceAgent[] = [];
    for (const file of files.toSorted()) {
      if (!file.endsWith(".md") || file.startsWith(".")) continue;
      const text = yield* readText(path.join(dir, file));
      if (Option.isNone(text)) continue;
      const id = file.slice(0, -".md".length);
      agents.push({
        id,
        ...parseAgentBriefing(id, text.value),
        path: `${KOV_FOLDER}/agents/${file}`,
      });
    }
    return agents;
  });

  const databasesOf = (repo: string, env: Readonly<Record<string, string>>): DatabaseSpec[] => {
    const specs: DatabaseSpec[] = [];
    const url = pick(env, "DATABASE_URL", "POSTGRES_URL", "DB_URL");
    if (url !== undefined && /^postgres(ql)?:\/\//.test(url)) {
      specs.push({
        id: `${repo}:env-url`,
        repo,
        label: repo,
        source: "env-url",
        resolve: () => Effect.succeed(url),
      });
    }
    const fieldsUrl = databaseUrlFromFields(fieldsOf(env));
    if (fieldsUrl !== undefined) {
      specs.push({
        id: `${repo}:env-fields`,
        repo,
        label: repo,
        source: "env-fields",
        resolve: () => Effect.succeed(fieldsUrl),
      });
    }
    const secretName = pick(env, "AWS_SECRET_NAME");
    const accessKeyId = pick(env, "AWS_ACCESS_KEY_ID");
    const secretAccessKey = pick(env, "AWS_SECRET_ACCESS_KEY");
    if (secretName && accessKeyId && secretAccessKey && url === undefined) {
      specs.push({
        id: `${repo}:aws-secret`,
        repo,
        label: `${repo} (AWS ${secretName})`,
        source: "aws-secret",
        resolve: () =>
          getSecretString(
            {
              region: pick(env, "AWS_REGION", "AWS_DEFAULT_REGION") ?? "us-east-1",
              accessKeyId,
              secretAccessKey,
              sessionToken: pick(env, "AWS_SESSION_TOKEN"),
            },
            secretName,
          ).pipe(
            Effect.provide(context),
            Effect.mapError((error) => fail(`AWS: ${error.message}`)),
            Effect.flatMap((secret) => {
              const resolved = urlFromSecret(secret);
              return resolved === undefined
                ? Effect.fail(fail("The AWS secret has no database connection settings."))
                : Effect.succeed(resolved);
            }),
          ),
      });
    }
    return specs;
  };

  const scan = Effect.fn("WorkspaceTools.scan")(
    function* (projectId: ProjectId) {
      const root = yield* projectRoot(projectId);
      const dirs = yield* repoDirectories(root);
      const repos = (yield* Effect.forEach(dirs, withWorkspaceApps)).flat();
      const files = yield* environmentFiles(dirs);
      const environments = new Map<
        string,
        {
          readOnly: boolean;
          databases: DatabaseSpec[];
          apiUrls: ReturnType<typeof apiUrlsOf>;
          awsProfile: string | null;
        }
      >();
      for (const [name, entries] of files) {
        environments.set(name, {
          readOnly: isReadOnlyEnvironment(name),
          databases: entries.flatMap(({ repo, env }) => databasesOf(repo, env)),
          apiUrls: entries.flatMap(({ repo, env }) => apiUrlsOf(repo, env)),
          awsProfile: null,
        });
      }
      // The project's own env files come first: they name databases across repos.
      for (const [name, env] of yield* projectEnvironmentFiles(root)) {
        const current = environments.get(name);
        environments.set(name, {
          readOnly: isReadOnlyEnvironment(name),
          databases: [...projectDatabasesOf(env), ...(current?.databases ?? [])],
          apiUrls: [...apiUrlsOf(KOV_FOLDER, env), ...(current?.apiUrls ?? [])],
          awsProfile: awsLogsSettingsOf(env)?.profile ?? null,
        });
      }
      const agents = yield* agentsOf(root);
      return { repos, environments, agents, labels: yield* labelsOf(root) };
    },
    Effect.mapError((error) =>
      error._tag === "WorkspaceToolsError" ? error : fail("Could not read the project's files."),
    ),
  );

  const ORDER = [
    "local",
    "development",
    "dev",
    "homolog",
    "hml",
    "staging",
    "pre-prod",
    "production",
    "prod",
  ];
  const rank = (name: string) => {
    const index = ORDER.indexOf(name);
    return index === -1 ? ORDER.length : index;
  };

  const discover = Effect.fn("WorkspaceTools.discover")(function* (projectId: ProjectId) {
    const { repos, environments, agents, labels } = yield* scan(projectId);
    const list: WorkspaceEnvironment[] = [...environments.entries()]
      .toSorted(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
      .map(([name, { readOnly, databases, apiUrls, awsProfile }]) => ({
        name,
        readOnly,
        databases: databases.map(({ resolve: _resolve, ...database }) => database),
        apiUrls,
        awsProfile,
      }));
    return { repos, environments: list, agents, labels };
  });

  const resolveDatabase = Effect.fn("WorkspaceTools.resolveDatabase")(function* (
    ref: WorkspaceDatabaseRef,
  ) {
    const { environments } = yield* scan(ref.projectId);
    const environment = environments.get(ref.environment);
    const database = environment?.databases.find((item) => item.id === ref.databaseId);
    if (environment === undefined || database === undefined) {
      return yield* fail("This database is no longer in the project's settings.");
    }
    return { url: yield* database.resolve(), readOnly: environment.readOnly };
  });

  const query = Effect.fn("WorkspaceTools.query")(function* (input: WorkspaceQueryInput) {
    const { url, readOnly } = yield* resolveDatabase(input);
    return yield* runDatabaseQuery({
      url,
      sql: input.sql,
      allowWrites: input.allowWrites && !readOnly,
    });
  });

  const schema = Effect.fn("WorkspaceTools.schema")(function* (ref: WorkspaceDatabaseRef) {
    const { url } = yield* resolveDatabase(ref);
    return yield* readDatabaseSchema(url);
  });

  return WorkspaceToolsService.of({ discover, labels, query, schema });
});

export const layer = Layer.effect(
  WorkspaceToolsService,
  Effect.flatMap(ProjectService.ProjectService, (projects) => makeWith(projects.getShell)),
);

/** For tests: the service over a given project lookup instead of the project store. */
export const layerWithProjectShell = (getShell: GetProjectShell) =>
  Layer.effect(WorkspaceToolsService, makeWith(getShell));
