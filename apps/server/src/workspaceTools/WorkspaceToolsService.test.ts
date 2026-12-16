import { assert, describe, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { ProjectId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { FetchHttpClient } from "effect/http";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";

import * as ProjectService from "../project/ProjectService.ts";
import { parseDotenv } from "./parseDotenv.ts";
import * as WorkspaceToolsService from "./WorkspaceToolsService.ts";

const unexpected = (name: string) => () => Effect.die(new Error(`Unexpected call to ${name}`));
const projectId = ProjectId.make("project-1");

const withProject = (workspaceRoot: string) =>
  Layer.succeed(
    ProjectService.ProjectService,
    ProjectService.ProjectService.of({
      create: unexpected("create"),
      bootstrap: unexpected("bootstrap"),
      update: unexpected("update"),
      finishClone: unexpected("finishClone"),
      delete: unexpected("delete"),
      getById: unexpected("getById"),
      getByWorkspaceRoot: unexpected("getByWorkspaceRoot"),
      workspaceScanDirectory: unexpected("workspaceScanDirectory"),
      snapshot: Effect.die(new Error("Unexpected call to snapshot")),
      listPage: unexpected("listPage"),
      getShell: () =>
        Effect.succeedSome({
          id: projectId,
          title: "Company",
          workspaceRoot,
          defaultModelSelection: null,
          scripts: [],
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        }),
      listShells: unexpected("listShells"),
      topologyRevision: Effect.die(new Error("Unexpected call to topologyRevision")),
    }),
  );

const fixture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped();
  const write = (file: string, text: string) =>
    fs
      .makeDirectory(path.dirname(path.join(root, file)), { recursive: true })
      .pipe(Effect.andThen(fs.writeFileString(path.join(root, file), text)));
  yield* write("NOTES.md", "A loose file beside the repos.\n");
  yield* write(".kov/labels.json", '{"api/": "Backend · Store", "../etc": "no", "web": 3}');
  yield* write("api/.git/HEAD", "ref: refs/heads/main\n");
  yield* write("api/package.json", '{"dependencies":{"@nestjs/core":"10"}}');
  yield* write("api/src/main.ts", "SwaggerModule.setup('/docs/swagger', app, document);\n");
  yield* write("api/.env", "PORT=3333\nDATABASE_URL=postgres://u:p@localhost:5432/app\n");
  yield* write("api/.env.example", "DATABASE_URL=postgres://example\n");
  yield* write(
    "api/.env.production",
    "AWS_SECRET_NAME=prod/app\nAWS_ACCESS_KEY_ID=AKIA\nAWS_SECRET_ACCESS_KEY=secret\nAWS_REGION=sa-east-1\n",
  );
  yield* write("reports/.git/HEAD", "ref: refs/heads/main\n");
  yield* write("reports/pyproject.toml", '[tool.poetry.dependencies]\nfastapi = "^0.110"\n');
  yield* write(
    "reports/.env",
    'DATABASE_HOST=localhost\nDATABASE_NAME=reports\nDATABASE_USERNAME=me\nDATABASE_PASSWORD="p@ss"\n',
  );
  yield* write("web/.git/HEAD", "ref: refs/heads/main\n");
  yield* write(
    "web/package.json",
    '{"scripts":{"dev":"next dev -p 3001"},"dependencies":{"next":"14"}}',
  );
  yield* write(
    "web/.env.production",
    "NEXT_PUBLIC_API_URL=https://api.example.test/\nNEXT_PUBLIC_SENTRY_URL=https://sentry.example.test\nBACKEND_URL=https://me:pw@internal.test\n",
  );
  yield* write("notes/readme.md", "not a repo");
  yield* write("mono/.git/HEAD", "ref: refs/heads/main\n");
  yield* write("mono/package.json", '{"devDependencies":{"turbo":"2"}}');
  yield* write("mono/apps/api/package.json", '{"dependencies":{"@nestjs/core":"11"}}');
  yield* write("mono/apps/api/src/main.ts", 'SwaggerModule.setup("docs", app, document);\n');
  yield* write("mono/apps/web/package.json", '{"dependencies":{"next":"16"}}');
  yield* write("mono/apps/tools/package.json", '{"name":"tools"}');
  yield* write(
    ".kov/env/production.env",
    "PORTAL_DATABASE_URL=postgres://ro:hidden@portal.test:5432/portal\nDATABASE_URL_LIGA=postgresql://ro:hidden@liga.test/liga\nOTHER=1\n",
  );
  yield* write(".kov/env/homolog.env", "DATABASE_URL=postgres://ro:hidden@hml.test/app\n");
  yield* write(
    ".kov/agents/plantao.md",
    "---\nname: Plantão\ndescription: Cuida do fechamento\n---\n# Ignored heading\n",
  );
  yield* write(
    ".kov/agents/acesso.md",
    "# Suporte de acesso\n\nReset de senha e troca de e-mail.\n",
  );
  yield* write(".kov/agents/notes.txt", "not a briefing");
  return root;
});

const provide = (root: string) =>
  Effect.provide(
    WorkspaceToolsService.layer.pipe(
      Layer.provide(
        Layer.mergeAll(
          withProject(root),
          NodeServices.layer,
          NodeCrypto.layer,
          FetchHttpClient.layer,
        ),
      ),
    ),
  );

describe("WorkspaceToolsService", () => {
  it.effect("discovers repos, environments and their databases without exposing values", () =>
    Effect.gen(function* () {
      const root = yield* fixture;
      const discovery = yield* Effect.gen(function* () {
        const service = yield* WorkspaceToolsService.WorkspaceToolsService;
        return yield* service.discover(projectId);
      }).pipe(provide(root));

      assert.deepStrictEqual(discovery.repos, [
        {
          name: "api",
          kind: "nestjs",
          localUrl: "http://localhost:3333",
          openApiPath: "/docs/swagger-json",
        },
        {
          name: "mono/api",
          kind: "nestjs",
          localUrl: "http://localhost:3000",
          openApiPath: "/docs-json",
        },
        { name: "mono/web", kind: "nextjs", localUrl: "http://localhost:3000", openApiPath: null },
        {
          name: "reports",
          kind: "fastapi",
          localUrl: "http://localhost:8000",
          openApiPath: "/openapi.json",
        },
        { name: "web", kind: "nextjs", localUrl: "http://localhost:3001", openApiPath: null },
      ]);
      assert.deepStrictEqual(
        discovery.environments.map(({ name, readOnly, databases }) => ({
          name,
          readOnly,
          databases: databases.map((database) => database.id),
        })),
        [
          { name: "local", readOnly: false, databases: ["api:env-url", "reports:env-fields"] },
          { name: "homolog", readOnly: false, databases: [".kov:DATABASE_URL"] },
          {
            name: "production",
            readOnly: true,
            databases: [".kov:PORTAL_DATABASE_URL", ".kov:DATABASE_URL_LIGA", "api:aws-secret"],
          },
        ],
      );
      assert.deepStrictEqual(
        discovery.environments.map((environment) => environment.apiUrls),
        [[], [], [{ repo: "web", name: "NEXT_PUBLIC_API_URL", url: "https://api.example.test" }]],
      );
      assert.deepStrictEqual(discovery.agents, [
        {
          id: "acesso",
          name: "Suporte de acesso",
          description: "Reset de senha e troca de e-mail.",
          path: ".kov/agents/acesso.md",
        },
        {
          id: "plantao",
          name: "Plantão",
          description: "Cuida do fechamento",
          path: ".kov/agents/plantao.md",
        },
      ]);
      assert.deepStrictEqual(discovery.labels, { api: "Backend · Store" });
      assert.notInclude(JSON.stringify(discovery), "hidden");
      assert.notInclude(JSON.stringify(discovery), "p@ss");
      assert.notInclude(JSON.stringify(discovery), "me:pw");
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it("builds a connection URL from separate fields", () => {
    assert.strictEqual(
      WorkspaceToolsService.databaseUrlFromFields({
        host: "db",
        name: "app",
        user: "me",
        password: "p@ss",
      }),
      "postgres://me:p%40ss@db:5432/app",
    );
    assert.isTrue(WorkspaceToolsService.isReadOnlyEnvironment("pre-prod"));
    assert.isFalse(WorkspaceToolsService.isReadOnlyEnvironment("homolog"));
  });

  it("labels project databases and reads agent briefings", () => {
    assert.strictEqual(
      WorkspaceToolsService.projectDatabaseLabel("PORTAL_PRO_DATABASE_URL"),
      "portal-pro",
    );
    assert.strictEqual(WorkspaceToolsService.projectDatabaseLabel("DATABASE_URL_LIGA"), "liga");
    assert.strictEqual(WorkspaceToolsService.projectDatabaseLabel("DATABASE_URL"), "database");
    assert.deepStrictEqual(WorkspaceToolsService.parseAgentBriefing("x", "just text"), {
      name: "x",
      description: "just text",
    });
  });

  it("reads folder labels and drops anything unsafe or broken", () => {
    assert.deepStrictEqual(
      WorkspaceToolsService.parseLabels(
        JSON.stringify({
          "./backend-api/": "  Backend · Store  ",
          "apps/web": "Frontend",
          "/abs": "no",
          "a/../b": "no",
          empty: "  ",
          number: 1,
        }),
      ),
      { "backend-api": "Backend · Store", "apps/web": "Frontend" },
    );
    assert.deepStrictEqual(
      WorkspaceToolsService.parseLabelsFile(
        JSON.stringify({
          groups: [
            { name: " STORE ", folders: ["api", "web/", "a/b", "../x", 3] },
            { name: "", folders: ["x"] },
            { name: "BAD" },
          ],
          labels: { api: "Backend" },
        }),
      ),
      { labels: { api: "Backend" }, groups: [{ name: "STORE", folders: ["api", "web"] }] },
    );
    assert.deepStrictEqual(WorkspaceToolsService.parseLabels("not json"), {});
    assert.deepStrictEqual(WorkspaceToolsService.parseLabels("[1]"), {});
  });

  it("parses dotenv files", () => {
    assert.deepStrictEqual(
      parseDotenv("# c\nexport A=1\nB=\"two words\"\nC=three # note\nD='x#y'\n"),
      { A: "1", B: "two words", C: "three", D: "x#y" },
    );
  });
});
