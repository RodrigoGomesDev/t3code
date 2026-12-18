import {
  AccountsOverview,
  HttpClientMethod,
  OrchestratorMcpFailure,
  WorkspaceDiscovery,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import * as AccountPresets from "../../../accounts/AccountPresets.ts";
import * as HttpClientService from "../../../httpClient/HttpClientService.ts";
import * as CloudWatchLogsService from "../../../workspaceTools/CloudWatchLogsService.ts";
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
    CloudWatchLogsService.CloudWatchLogsService,
    AccountPresets.AccountPresets,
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
    "List this thread's project repos (kind, local dev URL, OpenAPI path) and environments with their database ids. Credentials stay on the server. An environment with `awsProfile` has CloudWatch logs (kov_log_groups, kov_logs) and Cognito users (kov_cognito_users). Call before kov_db_schema, kov_db_query, kov_http_request, the log tools, or kov_cognito_users.",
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

const LogEnvironment = {
  environment: Schema.String.annotate({
    description: "Environment name from kov_workspace_discover whose `awsProfile` is set.",
  }),
};

const LogGroupsTool = Tool.make("kov_log_groups", {
  ...shared,
  description:
    "List the CloudWatch log groups of a project environment, read with the AWS profile its `.kov/env/<environment>.env` names. Full-access threads only.",
  parameters: Schema.Struct(LogEnvironment),
  success: Schema.Struct({ groups: Schema.Array(Schema.String) }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const LogsTool = Tool.make("kov_logs", {
  ...shared,
  description:
    'Read recent CloudWatch log events of a project environment, newest first, e.g. to investigate an error. Narrow with a CloudWatch filter pattern such as `ERROR` or `"user-id"`. Logs can hold personal data: quote only what the user needs. Full-access threads only.',
  parameters: Schema.Struct({
    ...LogEnvironment,
    logGroup: Schema.String.annotate({ description: "A group from kov_log_groups." }),
    filterPattern: Schema.optional(
      Schema.String.annotate({ description: "CloudWatch filter pattern. Default: every event." }),
    ),
    minutes: Schema.optional(
      Schema.Number.annotate({ description: "How far back to look. Default 60, at most 14 days." }),
    ),
    limit: Schema.optional(
      Schema.Number.annotate({ description: "Most events to return. Default 100, at most 200." }),
    ),
  }),
  success: Schema.Struct({
    events: Schema.Array(
      Schema.Struct({ time: Schema.String, stream: Schema.String, message: Schema.String }),
    ),
    truncated: Schema.Boolean,
  }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const CognitoUsersTool = Tool.make("kov_cognito_users", {
  ...shared,
  description:
    "Find a person in every Cognito user pool of a project environment's AWS account: which pools have them, their status (CONFIRMED, FORCE_CHANGE_PASSWORD, RESET_REQUIRED...), whether they are enabled, and their groups. Read-only; to change a user, propose the `aws cognito-idp` command and wait for the user's OK. Full-access threads only.",
  parameters: Schema.Struct({
    ...LogEnvironment,
    query: Schema.String.annotate({
      description: "A full email (exact match), the start of an email, or a user's sub.",
    }),
  }),
  success: Schema.Struct({
    matches: Schema.Array(
      Schema.Struct({
        poolId: Schema.String,
        poolName: Schema.String,
        users: Schema.Array(
          Schema.Struct({
            username: Schema.String,
            email: Schema.NullOr(Schema.String),
            status: Schema.String,
            enabled: Schema.Boolean,
            emailVerified: Schema.Boolean,
            groups: Schema.Array(Schema.String),
            created: Schema.NullOr(Schema.String),
          }),
        ),
      }),
    ),
    searchedPools: Schema.Number,
    failedPools: Schema.Array(Schema.String),
  }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const AccountsTool = Tool.make("kov_accounts", {
  ...shared,
  description:
    "List the accounts this thread's project uses (`.kov/accounts.json`): CLI accounts (GitHub, GitLab, AWS, Supabase, keychain variables) with their login or profile and whether a token was found, and web links with their Chrome profile, plus the personal preset. Your shell already has the project's CLI credentials as environment variables (GH_TOKEN, GITLAB_TOKEN, AWS_PROFILE...); never switch global CLI accounts. No secret values are returned.",
  success: AccountsOverview,
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const KovToolkit = Toolkit.make(
  WorkspaceDiscoverTool,
  DatabaseSchemaTool,
  DatabaseQueryTool,
  HttpRequestTool,
  LogGroupsTool,
  LogsTool,
  CognitoUsersTool,
  AccountsTool,
);
