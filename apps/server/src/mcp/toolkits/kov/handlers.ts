import {
  type DatabaseTable,
  OrchestratorMcpFailure,
  type ProjectId,
  type WorkspaceToolsError,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import * as AccountPresets from "../../../accounts/AccountPresets.ts";
import * as HttpClientService from "../../../httpClient/HttpClientService.ts";
import * as CloudWatchLogsService from "../../../workspaceTools/CloudWatchLogsService.ts";
import * as WorkspaceToolsService from "../../../workspaceTools/WorkspaceToolsService.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { assertLiveCaller, loadCaller } from "../../threadAccess.ts";
import { KovToolkit } from "./tools.ts";

export const MAX_QUERY_ROWS = 200;
export const MAX_CELL_CHARS = 2_000;
export const MAX_HTTP_BODY_BYTES = 20 * 1024;
export const MAX_LOG_EVENTS = 200;
export const MAX_LOG_MESSAGE_CHARS = 4_000;
const DEFAULT_LOG_MINUTES = 60;
const DEFAULT_LOG_EVENTS = 100;

/** Headers an agent acts on; cookies and the rest stay out of its context. */
const KEPT_RESPONSE_HEADERS = new Set([
  "allow",
  "content-length",
  "content-type",
  "link",
  "location",
  "retry-after",
  "www-authenticate",
  "x-request-id",
  "x-total-count",
]);

/**
 * These tools use credentials only the server holds and reach any host it can, like a terminal,
 * so a thread gets them only where it could already run commands freely.
 */
const callerProject = Effect.fn("KovMcp.callerProject")(function* (options: {
  readonly fullAccess: boolean;
}) {
  const caller = yield* loadCaller();
  yield* assertLiveCaller(caller);
  if (caller.caller === undefined) {
    return yield* new OrchestratorMcpFailure({
      code: "thread_credential_required",
      message: "Kov's workspace tools act for the calling thread's project.",
    });
  }
  if (options.fullAccess && caller.limits.runtimeMode !== "full-access") {
    return yield* new OrchestratorMcpFailure({
      code: "capability_denied",
      message:
        "Kov's database and HTTP tools run with this machine's access, like a terminal, so they need a full-access thread. Ask the user to switch this thread to full access.",
    });
  }
  return caller.caller.projectId;
});

/** Workspace errors are written for people: no paths or credentials. */
const workspaceFailure = Effect.mapError(
  (error: WorkspaceToolsError) =>
    new OrchestratorMcpFailure({ code: "invalid_request", message: error.message }),
);

/** `fk a,b -> s.t(x,y)` per key, so an agent can write joins without guessing. */
const formatForeignKeys = (table: DatabaseTable) => {
  const keys = new Map<string, { columns: string[]; target: string; refColumns: string[] }>();
  for (const fk of table.foreignKeys ?? []) {
    const key = keys.get(fk.name) ?? {
      columns: [],
      target: `${fk.refSchema}.${fk.refTable}`,
      refColumns: [],
    };
    key.columns.push(fk.column);
    key.refColumns.push(fk.refColumn);
    keys.set(fk.name, key);
  }
  return [...keys.values()]
    .map((key) => ` fk ${key.columns.join(",")} -> ${key.target}(${key.refColumns.join(",")})`)
    .join(";");
};

export const formatTables = (tables: ReadonlyArray<DatabaseTable>) =>
  tables
    .map(
      (table) =>
        `${table.schema}.${table.name}(${table.columns.map((column) => `${column.name} ${column.type}`).join(", ")})${formatForeignKeys(table)}`,
    )
    .join("\n");

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

const clipCell = (cell: string | null) => (cell === null ? null : clip(cell, MAX_CELL_CHARS));

const failed = (message: string) =>
  new OrchestratorMcpFailure({ code: "orchestration_error", message });

const clipBody = (body: string) => {
  const bytes = Buffer.from(body, "utf8");
  if (bytes.length <= MAX_HTTP_BODY_BYTES) return { body, clipped: false };
  // A cut inside a multi-byte character decodes to U+FFFD; drop it.
  const text = bytes
    .subarray(0, MAX_HTTP_BODY_BYTES)
    .toString("utf8")
    .replace(/\uFFFD$/, "");
  return { body: text, clipped: true };
};

const keptHeaders = (headers: ReadonlyArray<{ readonly name: string; readonly value: string }>) =>
  Object.fromEntries(
    headers
      .filter(({ name }) => KEPT_RESPONSE_HEADERS.has(name.toLowerCase()))
      .map(({ name, value }) => [name.toLowerCase(), value]),
  );

const databaseRef = (
  projectId: ProjectId,
  input: { readonly environment: string; readonly databaseId: string },
) => ({ projectId, environment: input.environment, databaseId: input.databaseId });

export const layer = McpToolAccess.toLayer(KovToolkit, {
  kov_workspace_discover: McpToolAccess.readsAsCaller(() =>
    Effect.gen(function* () {
      const projectId = yield* callerProject({ fullAccess: false });
      const workspace = yield* WorkspaceToolsService.WorkspaceToolsService;
      return yield* workspace.discover(projectId).pipe(workspaceFailure);
    }),
  ),
  kov_db_schema: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const projectId = yield* callerProject({ fullAccess: true });
      const workspace = yield* WorkspaceToolsService.WorkspaceToolsService;
      const result = yield* workspace.schema(databaseRef(projectId, input)).pipe(workspaceFailure);
      if (result._tag === "Failed")
        return yield* new OrchestratorMcpFailure({
          code: "orchestration_error",
          message: result.message,
        });
      return { tableCount: result.tables.length, tables: formatTables(result.tables) };
    }),
  ),
  kov_db_query: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const projectId = yield* callerProject({ fullAccess: true });
      const workspace = yield* WorkspaceToolsService.WorkspaceToolsService;
      // The service runs production-like environments read-only whatever `allowWrites` says.
      const result = yield* workspace
        .query({
          ...databaseRef(projectId, input),
          sql: input.sql,
          allowWrites: input.allowWrites === true,
        })
        .pipe(workspaceFailure);
      if (result._tag === "Failed")
        return yield* new OrchestratorMcpFailure({
          code: "orchestration_error",
          message: result.message,
        });
      return {
        columns: result.columns,
        rows: result.rows.slice(0, MAX_QUERY_ROWS).map((row) => row.map(clipCell)),
        rowCount: result.rowCount,
        truncated: result.truncated || result.rows.length > MAX_QUERY_ROWS,
        durationMs: result.durationMs,
      };
    }),
  ),
  kov_http_request: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      yield* callerProject({ fullAccess: true });
      const http = yield* HttpClientService.HttpClientService;
      const result = yield* http.send({
        request: {
          method: input.method,
          url: input.url,
          headers: Object.entries(input.headers ?? {}).map(([name, value]) => ({
            name,
            value,
            enabled: true,
          })),
          body: input.body ?? "",
        },
      });
      if (result._tag === "Failed")
        return yield* new OrchestratorMcpFailure({
          code: "orchestration_error",
          message: result.message,
        });
      const { body, clipped } = clipBody(result.body);
      return {
        status: result.status,
        headers: keptHeaders(result.headers),
        body,
        bodyBytes: result.bodyBytes,
        bodyTruncated: clipped || result.bodyTruncated,
        durationMs: result.durationMs,
      };
    }),
  ),
  kov_log_groups: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const projectId = yield* callerProject({ fullAccess: true });
      const logs = yield* CloudWatchLogsService.CloudWatchLogsService;
      const result = yield* logs
        .logGroups({ projectId, environment: input.environment })
        .pipe(workspaceFailure);
      if (result._tag === "Failed") return yield* failed(result.message);
      return { groups: result.groups };
    }),
  ),
  kov_logs: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const projectId = yield* callerProject({ fullAccess: true });
      const logs = yield* CloudWatchLogsService.CloudWatchLogsService;
      const limit = Math.min(input.limit ?? DEFAULT_LOG_EVENTS, MAX_LOG_EVENTS);
      const result = yield* logs
        .logs({
          projectId,
          environment: input.environment,
          logGroup: input.logGroup,
          filterPattern: input.filterPattern ?? "",
          minutes: input.minutes ?? DEFAULT_LOG_MINUTES,
          limit,
        })
        .pipe(workspaceFailure);
      if (result._tag === "Failed") return yield* failed(result.message);
      return {
        events: result.events.slice(0, MAX_LOG_EVENTS).map((event) => ({
          time: DateTime.formatIso(DateTime.makeUnsafe(event.timestamp)),
          stream: event.stream,
          message: clip(event.message.trimEnd(), MAX_LOG_MESSAGE_CHARS),
        })),
        truncated: result.truncated || result.events.length > MAX_LOG_EVENTS,
      };
    }),
  ),
  kov_cognito_users: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const projectId = yield* callerProject({ fullAccess: true });
      const aws = yield* CloudWatchLogsService.CloudWatchLogsService;
      const result = yield* aws
        .cognitoUsers({ projectId, environment: input.environment, query: input.query })
        .pipe(workspaceFailure);
      if (result._tag === "Failed") return yield* failed(result.message);
      return {
        matches: result.matches.map((match) => ({
          poolId: match.poolId,
          poolName: match.poolName,
          users: match.users.map((user) => ({
            username: user.username,
            email: user.email,
            status: user.status,
            enabled: user.enabled,
            emailVerified: user.emailVerified,
            groups: user.groups,
            created: user.created,
          })),
        })),
        searchedPools: result.searchedPools,
        failedPools: result.failures.map((failure) => `${failure.poolName}: ${failure.message}`),
      };
    }),
  ),
  kov_accounts: McpToolAccess.readsAsCaller(() =>
    Effect.gen(function* () {
      const projectId = yield* callerProject({ fullAccess: false });
      const accounts = yield* AccountPresets.AccountPresets;
      return yield* accounts
        .overview(projectId)
        .pipe(
          Effect.mapError(
            (error) =>
              new OrchestratorMcpFailure({ code: "invalid_request", message: error.message }),
          ),
        );
    }),
  ),
});
