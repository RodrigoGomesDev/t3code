import * as Schema from "effect/Schema";

import { ProjectId } from "./baseSchemas.ts";

export const DatabaseConnection = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  /** A `postgres://user:pass@host:5432/db` URL. */
  url: Schema.String,
  /** Queries run inside a read-only transaction unless this is set. */
  allowWrites: Schema.Boolean,
});
export type DatabaseConnection = typeof DatabaseConnection.Type;

export const DatabaseConnectionList = Schema.Struct({
  connections: Schema.Array(DatabaseConnection),
});
export type DatabaseConnectionList = typeof DatabaseConnectionList.Type;

export const DatabaseGetConnectionsInput = Schema.Struct({ projectId: ProjectId });
export type DatabaseGetConnectionsInput = typeof DatabaseGetConnectionsInput.Type;

export const DatabaseSaveConnectionsInput = Schema.Struct({
  projectId: ProjectId,
  list: DatabaseConnectionList,
});
export type DatabaseSaveConnectionsInput = typeof DatabaseSaveConnectionsInput.Type;

export const DatabaseQueryInput = Schema.Struct({
  url: Schema.String,
  sql: Schema.String,
  allowWrites: Schema.Boolean,
});
export type DatabaseQueryInput = typeof DatabaseQueryInput.Type;

export const DATABASE_MAX_ROWS = 500;

export const DatabaseQueryResult = Schema.Union([
  Schema.TaggedStruct("Rows", {
    columns: Schema.Array(Schema.String),
    /** Cells rendered as text; `null` stays null. At most `DATABASE_MAX_ROWS` rows. */
    rows: Schema.Array(Schema.Array(Schema.NullOr(Schema.String))),
    rowCount: Schema.Number,
    truncated: Schema.Boolean,
    durationMs: Schema.Number,
  }),
  Schema.TaggedStruct("Failed", { message: Schema.String }),
]);
export type DatabaseQueryResult = typeof DatabaseQueryResult.Type;

export const DatabaseSchemaInput = Schema.Struct({ url: Schema.String });
export type DatabaseSchemaInput = typeof DatabaseSchemaInput.Type;

/** One column of a foreign key; a multi-column key is several entries with the same `name`. */
export const DatabaseForeignKey = Schema.Struct({
  name: Schema.String,
  column: Schema.String,
  refSchema: Schema.String,
  refTable: Schema.String,
  refColumn: Schema.String,
});
export type DatabaseForeignKey = typeof DatabaseForeignKey.Type;

export const DatabaseTable = Schema.Struct({
  schema: Schema.String,
  name: Schema.String,
  columns: Schema.Array(Schema.Struct({ name: Schema.String, type: Schema.String })),
  /** Missing from older servers. */
  foreignKeys: Schema.optional(Schema.Array(DatabaseForeignKey)),
});
export type DatabaseTable = typeof DatabaseTable.Type;

export const DatabaseSchemaResult = Schema.Union([
  Schema.TaggedStruct("Schema", { tables: Schema.Array(DatabaseTable) }),
  Schema.TaggedStruct("Failed", { message: Schema.String }),
]);
export type DatabaseSchemaResult = typeof DatabaseSchemaResult.Type;

export class DatabaseStorageError extends Schema.TaggedError<DatabaseStorageError>()(
  "DatabaseStorageError",
  { cause: Schema.optional(Schema.Defect()) },
) {
  override get message(): string {
    return "Could not read or save this project's database connections.";
  }
}
