import { HttpClientMethod, OrchestratorMcpFailure, WorkspaceDiscovery } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import * as HttpClientService from "../../../httpClient/HttpClientService.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as WorkspaceToolsService from "../../../workspaceTools/WorkspaceToolsService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const shared = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    WorkspaceToolsService.WorkspaceToolsService,
    HttpClientService.HttpClientService,
  ],
};

const DatabaseRef = {
  environment: Schema.String.annotate({
    description: "Environment name from kov_workspace_discover, e.g. `local` or `production`.",
  }),
  databaseId: Schema.String.annotate({ description: "Database id from kov_workspace_discover." }),
};

const WorkspaceDiscoverTool = Tool.make("kov_workspace_discover", {
  ...shared,
  description:
    "List this thread's project repos (kind, local dev URL, OpenAPI path) and environments with their database ids. Credentials stay on the server. Call before kov_db_schema, kov_db_query, or kov_http_request.",
  success: WorkspaceDiscovery,
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const DatabaseSchemaTool = Tool.make("kov_db_schema", {
  ...shared,
  description:
    "List a project database's tables, one per line as `schema.table(column type, ...)` plus ` fk col -> schema.table(col)` per foreign key. Full-access threads only.",
  parameters: Schema.Struct(DatabaseRef),
  success: Schema.Struct({ tableCount: Schema.Number, tables: Schema.String }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const DatabaseQueryTool = Tool.make("kov_db_query", {
  ...shared,
  description:
    "Run SQL on a project database with the server's credentials; several statements return the last one's rows. Read-only unless `allowWrites` is true. Production-like environments are always read-only. Prefer `limit`: at most 200 rows come back. Never print or ask for credentials. Full-access threads only.",
  parameters: Schema.Struct({
    ...DatabaseRef,
    sql: Schema.String,
    allowWrites: Schema.optional(
      Schema.Boolean.annotate({
        description: "Run writes. Default false. Only when the user asked for the change.",
      }),
    ),
  }),
  success: Schema.Struct({
    columns: Schema.Array(Schema.String),
    rows: Schema.Array(Schema.Array(Schema.NullOr(Schema.String))),
    rowCount: Schema.Number,
    truncated: Schema.Boolean,
    durationMs: Schema.Number,
  }),
})
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const HttpRequestTool = Tool.make("kov_http_request", {
  ...shared,
  description:
    "Send an HTTP request from the Kov server, e.g. to a local dev server such as http://localhost:3333. kov_workspace_discover lists each repo's local URL and OpenAPI path. Returns status, key headers, and up to 20 KB of body. Full-access threads only.",
  parameters: Schema.Struct({
    method: HttpClientMethod,
    url: Schema.String,
    headers: Schema.optional(Schema.Record(Schema.String, Schema.String)),
    body: Schema.optional(Schema.String),
  }),
  success: Schema.Struct({
    status: Schema.Number,
    headers: Schema.Record(Schema.String, Schema.String),
    body: Schema.String,
    bodyBytes: Schema.Number,
    bodyTruncated: Schema.Boolean,
    durationMs: Schema.Number,
  }),
})
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, true)
  .annotate(Tool.OpenWorld, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const KovToolkit = Toolkit.make(
  WorkspaceDiscoverTool,
  DatabaseSchemaTool,
  DatabaseQueryTool,
  HttpRequestTool,
);
