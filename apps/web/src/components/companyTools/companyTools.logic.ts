import type { WorkspaceSavedQuery, WorkspaceSavedQueryList } from "@t3tools/contracts";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";

const TOKEN_PREFIX = "rgcode:api-token:";

/** Tokens are a per-viewer convenience; the page works the same when storage is unavailable. */
export const readStoredToken = (key: string) => {
  try {
    return globalThis.localStorage?.getItem(`${TOKEN_PREFIX}${key}`) ?? "";
  } catch {
    return "";
  }
};

export const writeStoredToken = (key: string, value: string) => {
  try {
    if (value.trim() === "") globalThis.localStorage?.removeItem(`${TOKEN_PREFIX}${key}`);
    else globalThis.localStorage?.setItem(`${TOKEN_PREFIX}${key}`, value);
  } catch {
    // Storage can be blocked; the token then lasts for this view only.
  }
};

const HISTORY_PREFIX = "kov:sql-history:";
export const HISTORY_LIMIT = 30;

/** Newest first; running a query again moves it to the top instead of repeating it. */
export const pushHistory = (history: ReadonlyArray<string>, sql: string) => {
  const text = sql.trim();
  if (text === "") return history;
  return [text, ...history.filter((item) => item !== text)].slice(0, HISTORY_LIMIT);
};

/** History is per viewer, like tokens; a blocked or corrupt store reads as empty. */
export const readHistory = (key: string): ReadonlyArray<string> => {
  try {
    const parsed: unknown = JSON.parse(
      globalThis.localStorage?.getItem(`${HISTORY_PREFIX}${key}`) ?? "[]",
    );
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string").slice(0, HISTORY_LIMIT)
      : [];
  } catch {
    return [];
  }
};

export const writeHistory = (key: string, history: ReadonlyArray<string>) => {
  try {
    globalThis.localStorage?.setItem(`${HISTORY_PREFIX}${key}`, JSON.stringify(history));
  } catch {
    // Storage can be blocked; the history then lasts for this view only.
  }
};

let savedQuerySequence = 0;

/** Unique within a project's list, which is all an id needs to be. */
export const newSavedQueryId = (now: number) => {
  savedQuerySequence += 1;
  return `${now.toString(36)}-${savedQuerySequence.toString(36)}`;
};

/** Saving under a name that already exists replaces that query's SQL. */
export const saveQuery = (
  list: WorkspaceSavedQueryList,
  query: WorkspaceSavedQuery,
): WorkspaceSavedQueryList => {
  const existing = list.queries.find((item) => item.name === query.name);
  return existing === undefined
    ? { queries: [...list.queries, query] }
    : {
        queries: list.queries.map((item) =>
          item.id === existing.id ? { ...item, sql: query.sql } : item,
        ),
      };
};

/** First line of the SQL, for a one-line list entry. */
export const sqlPreview = (sql: string) => sql.trim().split(/\r?\n/)[0] ?? "";

const LAST_PROJECT_KEY = "kov:tools-last-project";

/** The project and environment last opened on the Tools page, so the next visit starts there. */
export interface LastToolsProject {
  readonly environmentId: string;
  readonly projectId: string;
  readonly envName: string | null;
}

export const readLastToolsProject = (): LastToolsProject | null => {
  try {
    const parsed: unknown = JSON.parse(
      globalThis.localStorage?.getItem(LAST_PROJECT_KEY) ?? "null",
    );
    if (typeof parsed !== "object" || parsed === null) return null;
    const { environmentId, projectId, envName } = parsed as Record<string, unknown>;
    if (typeof environmentId !== "string" || typeof projectId !== "string") return null;
    return { environmentId, projectId, envName: typeof envName === "string" ? envName : null };
  } catch {
    return null;
  }
};

export const writeLastToolsProject = (value: LastToolsProject) => {
  try {
    globalThis.localStorage?.setItem(LAST_PROJECT_KEY, JSON.stringify(value));
  } catch {
    // Storage can be blocked; the page then opens on the project picker.
  }
};

/** Search for `/tools` that opens the remembered project, or the picker when it is gone. */
export const lastToolsSearch = (
  remembered: LastToolsProject | null,
  projects: ReadonlyArray<EnvironmentProject>,
): { env?: string; project?: string } =>
  remembered !== null &&
  projects.some(
    (project) =>
      project.id === remembered.projectId &&
      project.environmentId === remembered.environmentId &&
      !project.isScratch &&
      !project.archivedAt,
  )
    ? { env: remembered.environmentId, project: remembered.projectId }
    : {};

/** The remembered environment when the project still has it, else the first one. */
export const pickEnvironmentName = (preferred: string | null, names: ReadonlyArray<string>) =>
  preferred !== null && names.includes(preferred) ? preferred : (names[0] ?? null);

/** A login route found in the OpenAPI document, like `POST /auth/login`. */
export const findLoginEndpoint = <T extends { readonly method: string; readonly path: string }>(
  endpoints: ReadonlyArray<T>,
): T | undefined =>
  endpoints.find(
    (endpoint) =>
      endpoint.method === "POST" &&
      /(?:^|\/)(?:log-?in|sign-?in|authenticate|session|auth\/token|token)(?:\/|$)/i.test(
        endpoint.path,
      ) &&
      !/refresh|logout|forgot|reset|register|sign-?up/i.test(endpoint.path),
  );

const TOKEN_FIELDS = ["access_token", "accessToken", "token", "jwt", "id_token", "idToken"];

/** The token in a login response: a known field at the top or one level down, or a bare JWT. */
export const extractToken = (body: string): string | null => {
  const trimmed = body.trim();
  if (/^[\w-]+\.[\w-]+\.[\w-]+$/.test(trimmed)) return trimmed;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  const visit = (value: unknown, depth: number): string | null => {
    if (typeof value !== "object" || value === null || Array.isArray(value) || depth > 2) {
      return null;
    }
    const record = value as Record<string, unknown>;
    for (const field of TOKEN_FIELDS) {
      const candidate = record[field];
      if (typeof candidate === "string" && candidate.trim() !== "") return candidate.trim();
    }
    for (const nested of Object.values(record)) {
      const found = visit(nested, depth + 1);
      if (found !== null) return found;
    }
    return null;
  };
  return visit(parsed, 0);
};

/** How to log in to one API in one environment: the route and the JSON body to send. */
export interface ApiLogin {
  readonly path: string;
  readonly body: string;
}

const LOGIN_PREFIX = "kov:api-login:";
const BASE_URL_PREFIX = "kov:api-base-url:";

/** Login settings stay on this machine, next to the tokens they produce. */
export const readApiLogin = (key: string): ApiLogin | null => {
  try {
    const parsed: unknown = JSON.parse(
      globalThis.localStorage?.getItem(`${LOGIN_PREFIX}${key}`) ?? "null",
    );
    if (typeof parsed !== "object" || parsed === null) return null;
    const { path, body } = parsed as Record<string, unknown>;
    return typeof path === "string" && typeof body === "string" ? { path, body } : null;
  } catch {
    return null;
  }
};

export const writeApiLogin = (key: string, login: ApiLogin | null) => {
  try {
    if (login === null) globalThis.localStorage?.removeItem(`${LOGIN_PREFIX}${key}`);
    else globalThis.localStorage?.setItem(`${LOGIN_PREFIX}${key}`, JSON.stringify(login));
  } catch {
    // Storage can be blocked; the login then lasts for this view only.
  }
};

export const readBaseUrl = (key: string) => {
  try {
    return globalThis.localStorage?.getItem(`${BASE_URL_PREFIX}${key}`) ?? null;
  } catch {
    return null;
  }
};

export const writeBaseUrl = (key: string, value: string) => {
  try {
    if (value.trim() === "") globalThis.localStorage?.removeItem(`${BASE_URL_PREFIX}${key}`);
    else globalThis.localStorage?.setItem(`${BASE_URL_PREFIX}${key}`, value.trim());
  } catch {
    // Storage can be blocked; the URL then lasts for this view only.
  }
};

/**
 * The base URL an API view opens with: what was typed there before, else the repo's dev server
 * locally, else the only API address the environment's env files name.
 */
const GENERIC_URL_WORDS = new Set(["api", "url", "uri", "base", "host", "next", "public"]);

const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== "");

/**
 * How well an env variable's name fits an API repo: `SUBIDOMETRO_API_URL` fits `subidometro/api`.
 * Each name word found in the repo's name counts two, each one missing costs one.
 */
export const apiUrlFit = (repoName: string, variable: string) => {
  const repoWords = new Set(words(repoName.split("/")[0] ?? repoName));
  const nameWords = words(variable).filter((word) => !GENERIC_URL_WORDS.has(word));
  const found = nameWords.filter((word) => repoWords.has(word)).length;
  return found === 0 ? 0 : found * 2 - (nameWords.length - found);
};

/** The environment's API addresses, the best fit for this repo first, each address once. */
export const rankApiUrls = (
  repoName: string,
  apiUrls: ReadonlyArray<{ readonly name: string; readonly url: string }>,
) => {
  const best = new Map<string, number>();
  for (const item of apiUrls) {
    best.set(item.url, Math.max(best.get(item.url) ?? 0, apiUrlFit(repoName, item.name)));
  }
  const ranked = [...best].toSorted((a, b) => b[1] - a[1]);
  const [first, second] = ranked;
  return {
    urls: ranked.map(([url]) => url),
    preferred:
      first !== undefined && first[1] > 0 && (second === undefined || first[1] > second[1])
        ? first[0]
        : null,
  };
};

export const initialBaseUrl = (input: {
  readonly stored: string | null;
  readonly envName: string;
  readonly localUrl: string | null;
  readonly suggestions: ReadonlyArray<string>;
  /** An address whose variable clearly names this repo. */
  readonly preferred?: string | null;
}) => {
  if (input.stored !== null && input.stored !== "") return input.stored;
  if (input.envName === "local" && input.localUrl !== null) return input.localUrl;
  if (input.preferred) return input.preferred;
  const distinct = [...new Set(input.suggestions)];
  return distinct.length === 1 ? (distinct[0] ?? "") : "";
};

/**
 * The friendly name `.kov/labels.json` gives a repo, or an app inside one (`shop/api` is read at
 * `shop/api` or `shop/apps/api`, else as the repo's label plus the app's name).
 */
export const repoLabel = (
  labels: Readonly<Record<string, string>> | undefined,
  repoName: string,
): string | null => {
  if (labels === undefined) return null;
  const exact = labels[repoName];
  if (exact !== undefined) return exact;
  const slash = repoName.indexOf("/");
  if (slash < 0) return null;
  const repo = repoName.slice(0, slash);
  const app = repoName.slice(slash + 1);
  const inApps = labels[`${repo}/apps/${app}`];
  if (inApps !== undefined) return inApps;
  const parent = labels[repo];
  return parent === undefined ? null : `${parent} · ${app}`;
};
