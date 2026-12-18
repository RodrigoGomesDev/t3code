import { expect, it } from "@effect/vitest";
import {
  EnvironmentId,
  type HttpClientSendInput,
  ProjectId,
  ProviderInstanceId,
  type RuntimeMode,
  ThreadId,
  type WorkspaceDatabaseRef,
  type WorkspaceLogsInput,
  type WorkspaceQueryInput,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as McpToolkitSupport from "../../../../testkit/McpToolkitSupport.ts";
import * as AccountPresets from "../../../accounts/AccountPresets.ts";
import * as HttpClientService from "../../../httpClient/HttpClientService.ts";
import * as ThreadManagement from "../../../orchestration-v2/ThreadManagementService.ts";
import * as CloudWatchLogsService from "../../../workspaceTools/CloudWatchLogsService.ts";
import * as WorkspaceToolsService from "../../../workspaceTools/WorkspaceToolsService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { liveThreadShell } from "../../McpToolAccess.testkit.ts";
import * as KovHandlers from "./handlers.ts";
import { KovToolkit } from "./tools.ts";

const projectId = ProjectId.make("project:kov");
const threadId = ThreadId.make("thread:kov");

const state = {
  runtimeMode: "full-access" as RuntimeMode,
  queries: [] as Array<WorkspaceQueryInput>,
  schemas: [] as Array<WorkspaceDatabaseRef>,
  requests: [] as Array<HttpClientSendInput>,
  logs: [] as Array<WorkspaceLogsInput>,
};

const unexpected = (name: string) => () => Effect.die(new Error(`Unexpected call to ${name}`));

const layerServices = Layer.mergeAll(
  Layer.succeed(
    WorkspaceToolsService.WorkspaceToolsService,
    WorkspaceToolsService.WorkspaceToolsService.of({
      labels: unexpected("labels"),
      discover: (id) =>
        Effect.succeed({
          repos: [
            { name: id, kind: "nestjs", localUrl: "http://localhost:3333", openApiPath: "/docs" },
          ],
          environments: [],
        }),
      schema: (ref) => {
        state.schemas.push(ref);
        return Effect.succeed({
          _tag: "Schema",
          tables: [
            {
              schema: "public",
              name: "users",
              columns: [
                { name: "id", type: "uuid" },
                { name: "email", type: "text" },
              ],
            },
            {
              schema: "public",
              name: "orders",
              columns: [{ name: "user_id", type: "uuid" }],
              foreignKeys: [
                {
                  name: "orders_user_fk",
                  column: "user_id",
                  refSchema: "public",
                  refTable: "users",
                  refColumn: "id",
                },
              ],
            },
          ],
        });
      },
      query: (input) => {
        state.queries.push(input);
        return Effect.succeed({
          _tag: "Rows",
          columns: ["n"],
          rows: Array.from({ length: 250 }, (_, index) => [index === 0 ? "x".repeat(3_000) : null]),
          rowCount: 250,
          truncated: false,
          durationMs: 4,
        });
      },
    }),
  ),
  Layer.succeed(
    CloudWatchLogsService.CloudWatchLogsService,
    CloudWatchLogsService.CloudWatchLogsService.of({
      logGroups: ({ environment }) =>
        Effect.succeed(
          environment === "production"
            ? { _tag: "Groups", groups: ["/ecs/api-prod"] }
            : { _tag: "Failed", message: "No AWS_PROFILE in .kov/env/local.env." },
        ),
      cognitoUsers: ({ query }) =>
        Effect.succeed({
          _tag: "Users",
          matches: [
            {
              poolId: "us-east-1_abc",
              poolName: "Students - Production",
              users: [
                {
                  username: "u-1",
                  status: "FORCE_CHANGE_PASSWORD",
                  enabled: true,
                  email: query,
                  emailVerified: false,
                  name: "Ana",
                  sub: "u-1",
                  created: "2026-01-02T10:00:00Z",
                  modified: null,
                  groups: ["students"],
                },
              ],
            },
          ],
          searchedPools: 3,
          failures: [{ poolName: "Old pool", message: "AccessDenied" }],
          profile: "acme",
          region: "us-east-1",
        }),
      logs: (input) => {
        state.logs.push(input);
        return Effect.succeed({
          _tag: "Events",
          events: Array.from({ length: 250 }, (_, index) => ({
            id: String(index),
            timestamp: Date.UTC(2026, 11, 16, 12, 0, 0),
            stream: "api/1",
            message: index === 0 ? `${"y".repeat(5_000)}\n` : "ERROR boom\n",
          })),
          truncated: false,
        });
      },
    }),
  ),
  Layer.succeed(
    AccountPresets.AccountPresets,
    AccountPresets.AccountPresets.of({
      envForThread: () => Effect.succeed({}),
      overview: () =>
        Effect.succeed({
          project: {
            name: "Acme",
            chromeProfile: "acme.example",
            cli: [{ kind: "github", label: "acme-dev", detail: null, status: "ok" }],
            web: [
              { label: "Mail", url: "https://mail.example.com/", chromeProfile: "acme.example" },
            ],
            warnings: [],
          },
          personal: null,
          personalEnvApplies: false,
        }),
      openWeb: unexpected("openWeb"),
    }),
  ),
  Layer.succeed(
    HttpClientService.HttpClientService,
    HttpClientService.HttpClientService.of({
      send: (input) => {
        state.requests.push(input);
        return Effect.succeed({
          _tag: "Response",
          status: 201,
          headers: [
            { name: "Content-Type", value: "application/json" },
            { name: "Set-Cookie", value: "session=secret" },
          ],
          body: "é".repeat(KovHandlers.MAX_HTTP_BODY_BYTES),
          bodyBytes: 2 * KovHandlers.MAX_HTTP_BODY_BYTES,
          bodyTruncated: false,
          durationMs: 7,
        });
      },
      getCollection: unexpected("getCollection"),
      saveCollection: unexpected("saveCollection"),
    }),
  ),
  Layer.effect(
    ThreadManagement.ThreadManagementService,
    Effect.map(ThreadManagement.ThreadManagementService, (real) =>
      ThreadManagement.ThreadManagementService.of({
        ...real,
        getThreadShell: (id) =>
          Effect.succeed({
            ...liveThreadShell(id, { runtimeMode: state.runtimeMode }),
            projectId,
          }),
      }),
    ),
  ).pipe(Layer.provide(McpToolkitSupport.makeMcpTestBaseLayer({ name: "kov-tools" }))),
);

const threadScope: McpInvocationContext.McpInvocationScope = {
  environmentId: EnvironmentId.make("environment:kov"),
  requestNamespace: "kov-provider-session",
  thread: {
    threadId,
    providerSessionId: "kov-provider-session",
    providerInstanceId: ProviderInstanceId.make("codex"),
  },
  client: undefined,
  capabilities: new Set(),
  issuedAt: 0,
};

const call = <Name extends keyof typeof KovToolkit.tools>(
  name: Name,
  params: (typeof KovToolkit.tools)[Name]["parametersSchema"]["Type"],
  options: { readonly runtimeMode?: RuntimeMode; readonly scope?: typeof threadScope } = {},
) =>
  Effect.gen(function* () {
    state.runtimeMode = options.runtimeMode ?? "full-access";
    const toolkit = yield* KovToolkit;
    return yield* toolkit.handle(name, params as never).pipe(
      Stream.unwrap,
      Stream.runCollect,
      Effect.map((parts) => parts.at(-1)?.result),
      Effect.provideService(
        McpInvocationContext.McpInvocationContext,
        options.scope ?? threadScope,
      ),
    );
  });

const layerTest = McpToolAccess.HandlersLayer.layer(KovHandlers.layer).pipe(
  Layer.provideMerge(layerServices),
);

const ref = { environment: "production", databaseId: "api:DATABASE_URL" };

it.layer(layerTest)("Kov MCP tools", (it) => {
  it.effect("discover reads the calling thread's project, below full access too", () =>
    Effect.gen(function* () {
      expect(
        yield* call("kov_workspace_discover", {}, { runtimeMode: "approval-required" }),
      ).toEqual({
        repos: [
          {
            name: projectId,
            kind: "nestjs",
            localUrl: "http://localhost:3333",
            openApiPath: "/docs",
          },
        ],
        environments: [],
      });
    }),
  );

  it.effect("database and HTTP tools refuse threads below full access and outside clients", () =>
    Effect.gen(function* () {
      state.queries = [];
      state.requests = [];
      for (const runtimeMode of ["approval-required", "auto"] as const) {
        for (const result of [
          yield* call("kov_db_schema", ref, { runtimeMode }),
          yield* call("kov_db_query", { ...ref, sql: "select 1" }, { runtimeMode }),
          yield* call(
            "kov_http_request",
            { method: "GET", url: "http://localhost:3333" },
            { runtimeMode },
          ),
        ]) {
          expect(result).toMatchObject({
            _tag: "OrchestratorMcpFailure",
            code: "capability_denied",
          });
        }
      }
      const outside = { ...threadScope, thread: undefined };
      expect(
        yield* call("kov_db_query", { ...ref, sql: "select 1" }, { scope: outside }),
      ).toMatchObject({ _tag: "OrchestratorMcpFailure" });
      expect(state.queries).toEqual([]);
      expect(state.requests).toEqual([]);
    }),
  );

  it.effect("schema lists one table per line with its foreign keys", () =>
    Effect.gen(function* () {
      state.schemas = [];
      expect(yield* call("kov_db_schema", ref)).toEqual({
        tableCount: 2,
        tables:
          "public.users(id uuid, email text)\npublic.orders(user_id uuid) fk user_id -> public.users(id)",
      });
      expect(state.schemas).toEqual([{ projectId, ...ref }]);
    }),
  );

  it.effect("query is read-only by default and caps rows and cells", () =>
    Effect.gen(function* () {
      state.queries = [];
      const result = yield* call("kov_db_query", { ...ref, sql: "select n from t" });
      expect(result).toMatchObject({
        columns: ["n"],
        rowCount: 250,
        truncated: true,
        durationMs: 4,
      });
      const rows = (result as { readonly rows: ReadonlyArray<ReadonlyArray<string | null>> }).rows;
      expect(rows).toHaveLength(KovHandlers.MAX_QUERY_ROWS);
      expect(rows[0]?.[0]).toBe(`${"x".repeat(KovHandlers.MAX_CELL_CHARS)}…`);

      yield* call("kov_db_query", { ...ref, sql: "delete from t", allowWrites: true });
      expect(state.queries).toEqual([
        { projectId, ...ref, sql: "select n from t", allowWrites: false },
        { projectId, ...ref, sql: "delete from t", allowWrites: true },
      ]);
    }),
  );

  it.effect("HTTP request sends headers and returns key headers and a clipped body", () =>
    Effect.gen(function* () {
      state.requests = [];
      const result = yield* call("kov_http_request", {
        method: "POST",
        url: "http://localhost:3333/users",
        headers: { authorization: "Bearer t" },
        body: "{}",
      });
      expect(state.requests).toEqual([
        {
          request: {
            method: "POST",
            url: "http://localhost:3333/users",
            headers: [{ name: "authorization", value: "Bearer t", enabled: true }],
            body: "{}",
          },
        },
      ]);
      expect(result).toMatchObject({
        status: 201,
        headers: { "content-type": "application/json" },
        bodyBytes: 2 * KovHandlers.MAX_HTTP_BODY_BYTES,
        bodyTruncated: true,
        durationMs: 7,
      });
      const body = (result as { readonly body: string }).body;
      expect(body).toBe("é".repeat(KovHandlers.MAX_HTTP_BODY_BYTES / 2));
    }),
  );

  it.effect("accounts lists the project's logins and statuses, below full access too", () =>
    Effect.gen(function* () {
      const result = yield* call("kov_accounts", {}, { runtimeMode: "approval-required" });
      expect(result).toMatchObject({
        project: { name: "Acme", cli: [{ kind: "github", label: "acme-dev", status: "ok" }] },
        personalEnvApplies: false,
      });
    }),
  );

  it.effect("Cognito lookup returns matches and failed pools, full access only", () =>
    Effect.gen(function* () {
      expect(
        yield* call(
          "kov_cognito_users",
          { environment: "production", query: "ana@example.com" },
          { runtimeMode: "approval-required" },
        ),
      ).toMatchObject({ _tag: "OrchestratorMcpFailure", code: "capability_denied" });
      expect(
        yield* call("kov_cognito_users", { environment: "production", query: "ana@example.com" }),
      ).toEqual({
        matches: [
          {
            poolId: "us-east-1_abc",
            poolName: "Students - Production",
            users: [
              {
                username: "u-1",
                email: "ana@example.com",
                status: "FORCE_CHANGE_PASSWORD",
                enabled: true,
                emailVerified: false,
                groups: ["students"],
                created: "2026-01-02T10:00:00Z",
              },
            ],
          },
        ],
        searchedPools: 3,
        failedPools: ["Old pool: AccessDenied"],
      });
    }),
  );

  it.effect("log tools list groups and return capped events, full access only", () =>
    Effect.gen(function* () {
      state.logs = [];
      expect(yield* call("kov_log_groups", { environment: "production" })).toEqual({
        groups: ["/ecs/api-prod"],
      });
      expect(yield* call("kov_log_groups", { environment: "local" })).toMatchObject({
        _tag: "OrchestratorMcpFailure",
        message: "No AWS_PROFILE in .kov/env/local.env.",
      });
      expect(
        yield* call(
          "kov_logs",
          { environment: "production", logGroup: "/ecs/api-prod" },
          { runtimeMode: "approval-required" },
        ),
      ).toMatchObject({ _tag: "OrchestratorMcpFailure", code: "capability_denied" });
      expect(state.logs).toEqual([]);

      const result = yield* call("kov_logs", {
        environment: "production",
        logGroup: "/ecs/api-prod",
        filterPattern: "ERROR",
        limit: 999,
      });
      expect(state.logs).toEqual([
        {
          projectId,
          environment: "production",
          logGroup: "/ecs/api-prod",
          filterPattern: "ERROR",
          minutes: 60,
          limit: KovHandlers.MAX_LOG_EVENTS,
        },
      ]);
      const { events, truncated } = result as {
        readonly events: ReadonlyArray<{ time: string; stream: string; message: string }>;
        readonly truncated: boolean;
      };
      expect(truncated).toBe(true);
      expect(events).toHaveLength(KovHandlers.MAX_LOG_EVENTS);
      expect(events[0]?.message).toBe(`${"y".repeat(KovHandlers.MAX_LOG_MESSAGE_CHARS)}…`);
      expect(events[1]).toEqual({
        time: "2026-12-16T12:00:00.000Z",
        stream: "api/1",
        message: "ERROR boom",
      });
    }),
  );
});
