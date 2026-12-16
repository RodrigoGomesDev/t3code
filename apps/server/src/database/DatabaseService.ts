import { PgClient } from "@effect/sql-pg";
import {
  DATABASE_MAX_ROWS,
  DatabaseConnectionList,
  DatabaseStorageError,
  type DatabaseQueryInput,
  type DatabaseQueryResult,
  type DatabaseSchemaResult,
  type DatabaseTable,
  type ProjectId,
  WorkspaceSavedQueryList,
  WorkspaceToolsError,
} from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import { Reactivity } from "effect/reactivity";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import { USER_TYPES_SQL, isCodecFailure, makeFallbackRegistry } from "./pgFallbackCodec.ts";
import { splitSqlStatements } from "./splitSqlStatements.ts";

const QUERY_TIMEOUT = "30 seconds";

export class DatabaseService extends Context.Service<
  DatabaseService,
  {
    readonly query: (input: DatabaseQueryInput) => Effect.Effect<DatabaseQueryResult>;
    readonly schema: (url: string) => Effect.Effect<DatabaseSchemaResult>;
    readonly getConnections: (
      projectId: ProjectId,
    ) => Effect.Effect<DatabaseConnectionList, DatabaseStorageError>;
    readonly saveConnections: (input: {
      readonly projectId: ProjectId;
      readonly list: DatabaseConnectionList;
    }) => Effect.Effect<void, DatabaseStorageError>;
    readonly getSavedQueries: (
      projectId: ProjectId,
    ) => Effect.Effect<WorkspaceSavedQueryList, WorkspaceToolsError>;
    readonly saveSavedQueries: (input: {
      readonly projectId: ProjectId;
      readonly list: WorkspaceSavedQueryList;
    }) => Effect.Effect<void, WorkspaceToolsError>;
  }
>()("t3/database/DatabaseService") {}

const decodeList = Schema.decodeUnknownEffect(Schema.fromJsonString(DatabaseConnectionList));
const encodeList = Schema.encodeEffect(Schema.fromJsonString(DatabaseConnectionList));
const decodeSavedQueries = Schema.decodeUnknownEffect(
  Schema.fromJsonString(WorkspaceSavedQueryList),
);
const encodeSavedQueries = Schema.encodeEffect(Schema.fromJsonString(WorkspaceSavedQueryList));
const savedQueriesError = () =>
  new WorkspaceToolsError({ message: "Could not read or save this project's saved queries." });

/** Every cell becomes text so the wire stays one simple shape. */
export const cellText = (value: unknown): string | null => {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Uint8Array) return `\\x${Buffer.from(value).toString("hex")}`;
  return JSON.stringify(value, (_key, inner) =>
    typeof inner === "bigint" ? inner.toString() : inner,
  );
};

/** SqlError wraps the driver's error; the innermost message is the one Postgres wrote. */
export const rootMessage = (error: unknown): string => {
  let message = "The database rejected the request.";
  let current: unknown = error;
  for (let depth = 0; depth < 8 && typeof current === "object" && current !== null; depth++) {
    const text = "message" in current ? current.message : undefined;
    if (typeof text === "string" && text.trim() !== "") message = text;
    current =
      "cause" in current && current.cause !== undefined
        ? current.cause
        : "reason" in current
          ? current.reason
          : undefined;
  }
  return message;
};

const SCHEMA_SQL = `
  SELECT c.table_schema AS "schema", c.table_name AS "table",
    c.column_name AS "column", c.data_type AS "type"
  FROM information_schema.columns c
  JOIN information_schema.tables t
    ON t.table_schema = c.table_schema AND t.table_name = c.table_name
  WHERE c.table_schema NOT IN ('pg_catalog', 'information_schema')
    AND c.table_schema NOT LIKE 'pg_toast%'
  ORDER BY c.table_schema, c.table_name, c.ordinal_position
`;

// pg_catalog rather than information_schema: its constraint views hide tables the user can only read.
const FOREIGN_KEYS_SQL = `
  SELECT ns.nspname AS "schema", cl.relname AS "table", con.conname AS "name",
    a.attname AS "column", fns.nspname AS "refSchema", fcl.relname AS "refTable",
    fa.attname AS "refColumn"
  FROM pg_constraint con
  JOIN pg_class cl ON cl.oid = con.conrelid
  JOIN pg_namespace ns ON ns.oid = cl.relnamespace
  JOIN pg_class fcl ON fcl.oid = con.confrelid
  JOIN pg_namespace fns ON fns.oid = fcl.relnamespace
  CROSS JOIN LATERAL unnest(con.conkey, con.confkey) WITH ORDINALITY AS k(attnum, refattnum, position)
  JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.attnum
  JOIN pg_attribute fa ON fa.attrelid = con.confrelid AND fa.attnum = k.refattnum
  WHERE con.contype = 'f'
    AND ns.nspname NOT IN ('pg_catalog', 'information_schema')
    AND ns.nspname NOT LIKE 'pg_toast%'
  ORDER BY ns.nspname, cl.relname, con.conname, k.position
`;

export interface SchemaColumnRow {
  readonly schema: string;
  readonly table: string;
  readonly column: string;
  readonly type: string;
}

export interface SchemaForeignKeyRow {
  readonly schema: string;
  readonly table: string;
  readonly name: string;
  readonly column: string;
  readonly refSchema: string;
  readonly refTable: string;
  readonly refColumn: string;
}

export const groupSchemaRows = (
  columns: ReadonlyArray<SchemaColumnRow>,
  foreignKeys: ReadonlyArray<SchemaForeignKeyRow>,
): ReadonlyArray<DatabaseTable> => {
  const tables = new Map<string, DatabaseTable>();
  for (const row of columns) {
    const key = `${row.schema}.${row.table}`;
    const table = tables.get(key) ?? {
      schema: row.schema,
      name: row.table,
      columns: [],
      foreignKeys: [],
    };
    tables.set(key, {
      ...table,
      columns: [...table.columns, { name: row.column, type: row.type }],
    });
  }
  for (const row of foreignKeys) {
    const key = `${row.schema}.${row.table}`;
    const table = tables.get(key);
    if (table === undefined) continue;
    const { schema: _schema, table: _table, ...foreignKey } = row;
    tables.set(key, { ...table, foreignKeys: [...(table.foreignKeys ?? []), foreignKey] });
  }
  return [...tables.values()];
};

/** Encryption without certificate checks, as psql's `sslmode=require` and `prefer` do. */
const UNVERIFIED_TLS = { rejectUnauthorized: false } as const;

const isLocalHost = (host: string) =>
  host === "" ||
  host === "localhost" ||
  host === "[::1]" ||
  host.startsWith("127.") ||
  host.startsWith("/") ||
  host.startsWith("%2F");

/**
 * How to encrypt a connection, the way psql and DBeaver do: a URL without `sslmode` tries TLS
 * on a remote host (managed databases such as RDS refuse plaintext) and falls back to plaintext
 * when the server has no TLS; `require` encrypts without checking the certificate; `verify-*`,
 * `disable` and local hosts keep what the URL says.
 */
export const connectionTls = (
  url: string,
): { readonly ssl: typeof UNVERIFIED_TLS | undefined; readonly fallback: boolean } => {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return { ssl: undefined, fallback: false };
  }
  const mode = parsed.searchParams.get("sslmode");
  if (mode === "require") return { ssl: UNVERIFIED_TLS, fallback: false };
  if (mode === "prefer" || mode === "allow") return { ssl: UNVERIFIED_TLS, fallback: true };
  if (mode !== null || parsed.searchParams.has("host") || isLocalHost(parsed.hostname)) {
    return { ssl: undefined, fallback: false };
  }
  return { ssl: UNVERIFIED_TLS, fallback: true };
};

const refusedTls = (cause: unknown) => rootMessage(cause).includes("does not support TLS");

/**
 * Per database, a registry that reads its user-defined types (enum arrays, composites) instead
 * of failing the query. Filled on first use; a decoding failure drops it so new types load.
 */
const typeRegistries = new Map<string, ReturnType<typeof makeFallbackRegistry>["registry"]>();
const MAX_TYPE_REGISTRIES = 50;

const registryFor = (url: string) => {
  const cached = typeRegistries.get(url);
  if (cached !== undefined) return { registry: cached, load: () => Effect.void };
  const fallback = makeFallbackRegistry();
  const load = (client: PgClient.PgClient) =>
    client.unsafe<{ readonly oid: number }>(USER_TYPES_SQL).pipe(
      Effect.tap((rows) =>
        Effect.sync(() => {
          fallback.add(rows.map((row) => row.oid));
          if (typeRegistries.size >= MAX_TYPE_REGISTRIES) typeRegistries.clear();
          typeRegistries.set(url, fallback.registry);
        }),
      ),
      Effect.ignore,
    );
  return { registry: fallback.registry, load };
};

/** Opens a short-lived connection to the user's database for one operation. */
const withClient = <A, E>(url: string, use: (client: PgClient.PgClient) => Effect.Effect<A, E>) => {
  const types = registryFor(url);
  const open = (ssl: typeof UNVERIFIED_TLS | false | undefined) =>
    PgClient.makeClient({
      url: Redacted.make(url.trim()),
      connectTimeout: "10 seconds",
      applicationName: "t3code-fork",
      types: types.registry,
      ...(ssl === undefined ? {} : { ssl }),
    }).pipe(
      Effect.flatMap((client) => types.load(client).pipe(Effect.andThen(use(client)))),
      Effect.scoped,
      Effect.provide(Reactivity.layer),
    );
  const tls = connectionTls(url);
  const attempt = tls.fallback
    ? open(tls.ssl).pipe(Effect.catchIf(refusedTls, () => open(false)))
    : open(tls.ssl);
  return attempt.pipe(
    Effect.tapError((cause) =>
      Effect.sync(() => {
        if (isCodecFailure(rootMessage(cause))) typeRegistries.delete(url);
      }),
    ),
    // Keep connection strings and user SQL out of spans.
    Effect.withTracerEnabled(false),
    Effect.timeoutOption(QUERY_TIMEOUT),
    Effect.result,
  );
};

/**
 * `email = "a@b.com"` asks PostgreSQL for a column named a@b.com; say so when the missing column
 * was written in double quotes, since that is nearly always meant as text.
 */
export const queryHint = (message: string, sql: string) => {
  const missing = /^column "(.+)" does not exist/.exec(message)?.[1];
  if (missing === undefined || !sql.includes(`"${missing}"`)) return message;
  return `${message}. Double quotes name a column; write text in single quotes: '${missing.replaceAll("'", "''")}'.`;
};

const failure = (cause: unknown) => ({ _tag: "Failed", message: rootMessage(cause) }) as const;

export const runDatabaseQuery = Effect.fn("DatabaseService.query")(function* (
  input: DatabaseQueryInput,
) {
  const startedAt = yield* Clock.currentTimeMillis;
  const result = yield* withClient(input.url, (client) => {
    // The driver sends one statement per message, so a script runs statement by statement and
    // shows the rows of the last one.
    const run = Effect.reduce(
      splitSqlStatements(input.sql),
      (): ReadonlyArray<Record<string, unknown>> => [],
      (_previous, statement) => client.unsafe<Record<string, unknown>>(statement).unprepared,
    );
    return input.allowWrites
      ? run
      : client.withTransaction(
          client.unsafe("SET TRANSACTION READ ONLY").pipe(Effect.andThen(run)),
        );
  });
  if (result._tag === "Failure") {
    return { _tag: "Failed", message: queryHint(rootMessage(result.failure), input.sql) } as const;
  }
  if (Option.isNone(result.success)) {
    return { _tag: "Failed", message: "The query did not finish within 30 seconds." } as const;
  }
  const rows = result.success.value;
  const columns = rows[0] === undefined ? [] : Object.keys(rows[0]);
  return {
    _tag: "Rows",
    columns,
    rows: rows
      .slice(0, DATABASE_MAX_ROWS)
      .map((row) => columns.map((column) => cellText(row[column]))),
    rowCount: rows.length,
    truncated: rows.length > DATABASE_MAX_ROWS,
    durationMs: (yield* Clock.currentTimeMillis) - startedAt,
  } as const;
});

export const readDatabaseSchema = Effect.fn("DatabaseService.schema")(function* (url: string) {
  const result = yield* withClient(url, (client) =>
    Effect.all([
      client.unsafe<SchemaColumnRow>(SCHEMA_SQL),
      // Relations are extra; a database that refuses the catalog query still lists its tables.
      client.unsafe<SchemaForeignKeyRow>(FOREIGN_KEYS_SQL).pipe(Effect.orElseSucceed(() => [])),
    ]),
  );
  if (result._tag === "Failure") return failure(result.failure);
  if (Option.isNone(result.success)) {
    return {
      _tag: "Failed",
      message: "Reading the schema took longer than 30 seconds.",
    } as const;
  }
  const [columns, foreignKeys] = result.success.value;
  return { _tag: "Schema", tables: groupSchemaRows(columns, foreignKeys) } as const;
});

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // Created here, not in Migrations.ts, so a fork's table never takes a migration id upstream will use.
  yield* sql`
    CREATE TABLE IF NOT EXISTS database_connections (
      project_id TEXT PRIMARY KEY,
      document TEXT NOT NULL,
      updated_at TEXT NOT NULL
    ) WITHOUT ROWID
  `.pipe(Effect.orDie);
  yield* sql`
    CREATE TABLE IF NOT EXISTS workspace_saved_queries (
      project_id TEXT PRIMARY KEY,
      document TEXT NOT NULL,
      updated_at TEXT NOT NULL
    ) WITHOUT ROWID
  `.pipe(Effect.orDie);

  const query = runDatabaseQuery;
  const schema = readDatabaseSchema;

  const getConnections = Effect.fn("DatabaseService.getConnections")(
    function* (projectId: ProjectId) {
      const rows = yield* sql<{ readonly document: string }>`
      SELECT document FROM database_connections WHERE project_id = ${projectId}
    `;
      const row = rows[0];
      if (row === undefined) return { connections: [] };
      return yield* decodeList(row.document);
    },
    Effect.mapError((cause) => new DatabaseStorageError({ cause })),
  );

  const saveConnections = Effect.fn("DatabaseService.saveConnections")(
    function* ({
      projectId,
      list,
    }: {
      readonly projectId: ProjectId;
      readonly list: DatabaseConnectionList;
    }) {
      const document = yield* encodeList(list);
      const updatedAt = DateTime.formatIso(yield* DateTime.now);
      yield* sql`
        INSERT INTO database_connections (project_id, document, updated_at)
        VALUES (${projectId}, ${document}, ${updatedAt})
        ON CONFLICT (project_id) DO UPDATE SET
          document = excluded.document,
          updated_at = excluded.updated_at
      `;
    },
    Effect.mapError((cause) => new DatabaseStorageError({ cause })),
  );

  const getSavedQueries = Effect.fn("DatabaseService.getSavedQueries")(function* (
    projectId: ProjectId,
  ) {
    const rows = yield* sql<{ readonly document: string }>`
        SELECT document FROM workspace_saved_queries WHERE project_id = ${projectId}
      `;
    const row = rows[0];
    if (row === undefined) return { queries: [] };
    return yield* decodeSavedQueries(row.document);
  }, Effect.mapError(savedQueriesError));

  const saveSavedQueries = Effect.fn("DatabaseService.saveSavedQueries")(function* ({
    projectId,
    list,
  }: {
    readonly projectId: ProjectId;
    readonly list: WorkspaceSavedQueryList;
  }) {
    const document = yield* encodeSavedQueries(list);
    const updatedAt = DateTime.formatIso(yield* DateTime.now);
    yield* sql`
        INSERT INTO workspace_saved_queries (project_id, document, updated_at)
        VALUES (${projectId}, ${document}, ${updatedAt})
        ON CONFLICT (project_id) DO UPDATE SET
          document = excluded.document,
          updated_at = excluded.updated_at
      `;
  }, Effect.mapError(savedQueriesError));

  return DatabaseService.of({
    query,
    schema,
    getConnections,
    saveConnections,
    getSavedQueries,
    saveSavedQueries,
  });
});

export const layer = Layer.effect(DatabaseService, make);
