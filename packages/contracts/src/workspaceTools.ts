import * as Schema from "effect/Schema";

import { ProjectId } from "./baseSchemas.ts";
import { DatabaseQueryResult, DatabaseSchemaResult } from "./database.ts";

/** What a project's repos run on, read from their manifests. */
export const WorkspaceRepoKind = Schema.Literals([
  "nestjs",
  "fastapi",
  "nextjs",
  "node",
  "python",
  "other",
]);
export type WorkspaceRepoKind = typeof WorkspaceRepoKind.Type;

export const WorkspaceRepo = Schema.Struct({
  name: Schema.String,
  kind: WorkspaceRepoKind,
  /** The repo's local dev URL, from its port setting, when it serves HTTP. */
  localUrl: Schema.NullOr(Schema.String),
  /** Path of the OpenAPI document on that server, when the framework publishes one. */
  openApiPath: Schema.NullOr(Schema.String),
});
export type WorkspaceRepo = typeof WorkspaceRepo.Type;

/** Where a database's credentials come from. Values never leave the server. */
export const WorkspaceDatabaseSource = Schema.Literals(["env-url", "env-fields", "aws-secret"]);
export type WorkspaceDatabaseSource = typeof WorkspaceDatabaseSource.Type;

export const WorkspaceDatabase = Schema.Struct({
  id: Schema.String,
  repo: Schema.String,
  label: Schema.String,
  source: WorkspaceDatabaseSource,
});
export type WorkspaceDatabase = typeof WorkspaceDatabase.Type;

/** An API address some repo's env file sets, like a frontend's `NEXT_PUBLIC_API_URL`. */
export const WorkspaceApiUrl = Schema.Struct({
  repo: Schema.String,
  name: Schema.String,
  url: Schema.String,
});
export type WorkspaceApiUrl = typeof WorkspaceApiUrl.Type;

export const WorkspaceEnvironment = Schema.Struct({
  /** `local` for a repo's plain `.env`, otherwise the suffix of `.env.<name>`. */
  name: Schema.String,
  /** Production-like environments only ever run read-only queries. */
  readOnly: Schema.Boolean,
  databases: Schema.Array(WorkspaceDatabase),
  /** Missing from older servers. */
  apiUrls: Schema.optional(Schema.Array(WorkspaceApiUrl)),
  /** AWS CLI profile the project's `.kov/env/<name>.env` sets, for reading logs. Missing from older servers. */
  awsProfile: Schema.optional(Schema.NullOr(Schema.String)),
});
export type WorkspaceEnvironment = typeof WorkspaceEnvironment.Type;

/** A specialist agent briefing kept in the project's `.kov/agents/<id>.md`. */
export const WorkspaceAgent = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  description: Schema.String,
  /** Path of the briefing, relative to the project root. */
  path: Schema.String,
});
export type WorkspaceAgent = typeof WorkspaceAgent.Type;

export const WorkspaceDiscovery = Schema.Struct({
  repos: Schema.Array(WorkspaceRepo),
  environments: Schema.Array(WorkspaceEnvironment),
  /** Missing from older servers. */
  agents: Schema.optional(Schema.Array(WorkspaceAgent)),
  /** The project's `.kov/labels.json`, by relative path. Missing from older servers. */
  labels: Schema.optional(Schema.Record(Schema.String, Schema.String)),
});
export type WorkspaceDiscovery = typeof WorkspaceDiscovery.Type;

/**
 * Friendly names for the project's folders, from its `.kov/labels.json`, keyed by path relative
 * to the project root (`backend-api` -> `Backend · Store`).
 */
export const WorkspaceFolderGroup = Schema.Struct({
  name: Schema.String,
  /** Top-level folders, by name, in the order they were listed. */
  folders: Schema.Array(Schema.String),
});
export type WorkspaceFolderGroup = typeof WorkspaceFolderGroup.Type;

export const WorkspaceLabels = Schema.Struct({
  labels: Schema.Record(Schema.String, Schema.String),
  /** Sections the file tree puts top-level folders under. Missing from older servers. */
  groups: Schema.optional(Schema.Array(WorkspaceFolderGroup)),
});
export type WorkspaceLabels = typeof WorkspaceLabels.Type;

export const WorkspaceDiscoverInput = Schema.Struct({ projectId: ProjectId });
export type WorkspaceDiscoverInput = typeof WorkspaceDiscoverInput.Type;

export const WorkspaceDatabaseRef = Schema.Struct({
  projectId: ProjectId,
  environment: Schema.String,
  databaseId: Schema.String,
});
export type WorkspaceDatabaseRef = typeof WorkspaceDatabaseRef.Type;

export const WorkspaceQueryInput = Schema.Struct({
  ...WorkspaceDatabaseRef.fields,
  sql: Schema.String,
  /** Ignored for read-only environments. */
  allowWrites: Schema.Boolean,
});
export type WorkspaceQueryInput = typeof WorkspaceQueryInput.Type;

export const WorkspaceQueryResult = DatabaseQueryResult;
export type WorkspaceQueryResult = DatabaseQueryResult;
export const WorkspaceSchemaResult = DatabaseSchemaResult;
export type WorkspaceSchemaResult = DatabaseSchemaResult;

export const WorkspaceSqlSuggestInput = Schema.Struct({
  ...WorkspaceDatabaseRef.fields,
  /** What the user wants, in their words. */
  request: Schema.String,
  /** The editor's SQL, if any. */
  sql: Schema.String,
  /** The last run's error, to fix the SQL. */
  error: Schema.optional(Schema.String),
  /** Only shapes the prompt; queries enforce read-only on their own. */
  readOnly: Schema.Boolean,
});
export type WorkspaceSqlSuggestInput = typeof WorkspaceSqlSuggestInput.Type;

export const WorkspaceSqlSuggestResult = Schema.Union([
  Schema.TaggedStruct("Sql", { sql: Schema.String }),
  Schema.TaggedStruct("Failed", { message: Schema.String }),
]);
export type WorkspaceSqlSuggestResult = typeof WorkspaceSqlSuggestResult.Type;

export class WorkspaceToolsError extends Schema.TaggedError<WorkspaceToolsError>()(
  "WorkspaceToolsError",
  { message: Schema.String },
) {}

/** A query saved for a project; it runs against any of the project's databases and environments. */
export const WorkspaceSavedQuery = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  sql: Schema.String,
});
export type WorkspaceSavedQuery = typeof WorkspaceSavedQuery.Type;

export const WorkspaceSavedQueryList = Schema.Struct({
  queries: Schema.Array(WorkspaceSavedQuery),
});
export type WorkspaceSavedQueryList = typeof WorkspaceSavedQueryList.Type;

export const WorkspaceGetSavedQueriesInput = Schema.Struct({ projectId: ProjectId });
export type WorkspaceGetSavedQueriesInput = typeof WorkspaceGetSavedQueriesInput.Type;

export const WorkspaceSaveSavedQueriesInput = Schema.Struct({
  projectId: ProjectId,
  list: WorkspaceSavedQueryList,
});
export type WorkspaceSaveSavedQueriesInput = typeof WorkspaceSaveSavedQueriesInput.Type;

export const WorkspaceLogGroupsInput = Schema.Struct({
  projectId: ProjectId,
  environment: Schema.String,
});
export type WorkspaceLogGroupsInput = typeof WorkspaceLogGroupsInput.Type;

export const WorkspaceLogGroupsResult = Schema.Union([
  Schema.TaggedStruct("Groups", { groups: Schema.Array(Schema.String) }),
  Schema.TaggedStruct("Failed", { message: Schema.String }),
]);
export type WorkspaceLogGroupsResult = typeof WorkspaceLogGroupsResult.Type;

export const WorkspaceLogsInput = Schema.Struct({
  projectId: ProjectId,
  environment: Schema.String,
  logGroup: Schema.String,
  /** CloudWatch filter pattern; empty matches every event. */
  filterPattern: Schema.String,
  /** How far back to look. */
  minutes: Schema.Number,
  limit: Schema.Number,
});
export type WorkspaceLogsInput = typeof WorkspaceLogsInput.Type;

export const WorkspaceLogEvent = Schema.Struct({
  id: Schema.String,
  timestamp: Schema.Number,
  stream: Schema.String,
  message: Schema.String,
});
export type WorkspaceLogEvent = typeof WorkspaceLogEvent.Type;

export const WorkspaceLogsResult = Schema.Union([
  Schema.TaggedStruct("Events", {
    /** Newest first. */
    events: Schema.Array(WorkspaceLogEvent),
    /** More events matched than the limit. */
    truncated: Schema.Boolean,
  }),
  Schema.TaggedStruct("Failed", { message: Schema.String }),
]);
export type WorkspaceLogsResult = typeof WorkspaceLogsResult.Type;

export const WorkspaceCognitoUsersInput = Schema.Struct({
  projectId: ProjectId,
  environment: Schema.String,
  /** An email, the start of one, or a user's sub. */
  query: Schema.String,
});
export type WorkspaceCognitoUsersInput = typeof WorkspaceCognitoUsersInput.Type;

export const WorkspaceCognitoUser = Schema.Struct({
  username: Schema.String,
  status: Schema.String,
  enabled: Schema.Boolean,
  email: Schema.NullOr(Schema.String),
  emailVerified: Schema.Boolean,
  name: Schema.NullOr(Schema.String),
  sub: Schema.NullOr(Schema.String),
  /** ISO times, as AWS writes them. */
  created: Schema.NullOr(Schema.String),
  modified: Schema.NullOr(Schema.String),
  groups: Schema.Array(Schema.String),
});
export type WorkspaceCognitoUser = typeof WorkspaceCognitoUser.Type;

export const WorkspaceCognitoPoolMatch = Schema.Struct({
  poolId: Schema.String,
  poolName: Schema.String,
  users: Schema.Array(WorkspaceCognitoUser),
});
export type WorkspaceCognitoPoolMatch = typeof WorkspaceCognitoPoolMatch.Type;

export const WorkspaceCognitoUsersResult = Schema.Union([
  Schema.TaggedStruct("Users", {
    /** Only the pools where someone matched. */
    matches: Schema.Array(WorkspaceCognitoPoolMatch),
    searchedPools: Schema.Number,
    /** Pools AWS refused to search. */
    failures: Schema.Array(Schema.Struct({ poolName: Schema.String, message: Schema.String })),
    profile: Schema.String,
    region: Schema.NullOr(Schema.String),
  }),
  Schema.TaggedStruct("Failed", { message: Schema.String }),
]);
export type WorkspaceCognitoUsersResult = typeof WorkspaceCognitoUsersResult.Type;
