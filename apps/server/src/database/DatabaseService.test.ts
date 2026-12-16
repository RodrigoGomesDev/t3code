import { assert, describe, it } from "@effect/vitest";
import { ProjectId } from "@t3tools/contracts";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as DatabaseService from "./DatabaseService.ts";
import { splitSqlStatements } from "./splitSqlStatements.ts";

const TestLayer = DatabaseService.layer.pipe(
  Layer.provideMerge(NodeSqliteClient.layer({ filename: ":memory:" })),
);

// A throwaway Postgres to query, e.g. `postgres://tester@127.0.0.1:55432/postgres`.
const pgUrl = process.env.T3_FORK_TEST_PG_URL;

describe("DatabaseService", () => {
  it("encrypts remote connections the way psql does", () => {
    const tls = { rejectUnauthorized: false } as const;
    assert.deepStrictEqual(
      DatabaseService.connectionTls("postgres://u:p@db.example.rds.amazonaws.com:5432/app"),
      {
        ssl: tls,
        fallback: true,
      },
    );
    assert.deepStrictEqual(
      DatabaseService.connectionTls("postgres://u:p@db.example.test/app?sslmode=require"),
      {
        ssl: tls,
        fallback: false,
      },
    );
    assert.deepStrictEqual(
      DatabaseService.connectionTls("postgres://u:p@db.example.test/app?sslmode=prefer"),
      {
        ssl: tls,
        fallback: true,
      },
    );
    for (const url of [
      "postgres://u:p@localhost:5432/app",
      "postgres://u:p@127.0.0.1/app",
      "postgres://u:p@[::1]/app",
      "postgres://u:p@db.example.test/app?sslmode=disable",
      "postgres://u:p@db.example.test/app?sslmode=verify-full",
      "postgres://u:p@/app?host=/tmp/pg",
      "not a url",
    ]) {
      assert.deepStrictEqual(
        DatabaseService.connectionTls(url),
        { ssl: undefined, fallback: false },
        url,
      );
    }
  });

  it("renders cells as text", () => {
    assert.strictEqual(DatabaseService.cellText(null), null);
    assert.strictEqual(DatabaseService.cellText(42), "42");
    assert.strictEqual(DatabaseService.cellText(10n), "10");
    assert.strictEqual(DatabaseService.cellText({ a: 1 }), '{"a":1}');
  });

  it("groups columns and foreign keys by table", () => {
    const tables = DatabaseService.groupSchemaRows(
      [
        { schema: "public", table: "users", column: "id", type: "integer" },
        { schema: "public", table: "user_roles", column: "user_id", type: "integer" },
        { schema: "public", table: "user_roles", column: "role_id", type: "integer" },
      ],
      [
        {
          schema: "public",
          table: "user_roles",
          name: "user_roles_user_id_fkey",
          column: "user_id",
          refSchema: "public",
          refTable: "users",
          refColumn: "id",
        },
        {
          schema: "public",
          table: "gone",
          name: "gone_fkey",
          column: "x",
          refSchema: "public",
          refTable: "users",
          refColumn: "id",
        },
      ],
    );
    assert.deepStrictEqual(tables, [
      {
        schema: "public",
        name: "users",
        columns: [{ name: "id", type: "integer" }],
        foreignKeys: [],
      },
      {
        schema: "public",
        name: "user_roles",
        columns: [
          { name: "user_id", type: "integer" },
          { name: "role_id", type: "integer" },
        ],
        foreignKeys: [
          {
            name: "user_roles_user_id_fkey",
            column: "user_id",
            refSchema: "public",
            refTable: "users",
            refColumn: "id",
          },
        ],
      },
    ]);
  });

  it.effect("keeps each project's connections apart", () =>
    Effect.gen(function* () {
      const service = yield* DatabaseService.DatabaseService;
      const first = ProjectId.make("project-a");
      const connection = {
        id: "1",
        name: "Local",
        url: "postgres://localhost/app",
        allowWrites: false,
      };
      yield* service.saveConnections({ projectId: first, list: { connections: [connection] } });
      assert.deepStrictEqual(yield* service.getConnections(first), { connections: [connection] });
      assert.deepStrictEqual(yield* service.getConnections(ProjectId.make("project-b")), {
        connections: [],
      });
    }).pipe(Effect.provide(TestLayer)),
  );

  it.effect("keeps each project's saved queries apart", () =>
    Effect.gen(function* () {
      const service = yield* DatabaseService.DatabaseService;
      const first = ProjectId.make("project-a");
      const list = { queries: [{ id: "1", name: "Recent", sql: "select 1" }] };
      yield* service.saveSavedQueries({ projectId: first, list });
      assert.deepStrictEqual(yield* service.getSavedQueries(first), list);
      yield* service.saveSavedQueries({ projectId: first, list: { queries: [] } });
      assert.deepStrictEqual(yield* service.getSavedQueries(first), { queries: [] });
      assert.deepStrictEqual(yield* service.getSavedQueries(ProjectId.make("project-b")), {
        queries: [],
      });
    }).pipe(Effect.provide(TestLayer)),
  );

  it.effect("reports an unreachable database as a failure", () =>
    Effect.gen(function* () {
      const service = yield* DatabaseService.DatabaseService;
      const result = yield* service.query({
        url: "postgres://nobody@127.0.0.1:1/none",
        sql: "select 1",
        allowWrites: false,
      });
      assert.strictEqual(result._tag, "Failed");
    }).pipe(Effect.provide(TestLayer)),
  );

  describe.skipIf(pgUrl === undefined)("against a real Postgres", () => {
    const url = pgUrl ?? "";

    it.effect("reads rows, lists the schema and blocks writes unless allowed", () =>
      Effect.gen(function* () {
        const service = yield* DatabaseService.DatabaseService;
        const setup = yield* service.query({
          url,
          sql: "drop table if exists t3_fork_probe_child; create table if not exists t3_fork_probe(id int primary key, note text, data jsonb); delete from t3_fork_probe; insert into t3_fork_probe values (1, 'a', '{\"k\":1}'), (2, null, null); create table t3_fork_probe_child(id int primary key, probe_id int references t3_fork_probe(id))",
          allowWrites: true,
        });
        assert.strictEqual(setup._tag, "Rows", JSON.stringify(setup));

        const rows = yield* service.query({
          url,
          sql: "select id, note, data from t3_fork_probe order by id",
          allowWrites: false,
        });
        assert.strictEqual(rows._tag, "Rows", JSON.stringify(rows));
        if (rows._tag !== "Rows") return;
        assert.deepStrictEqual(rows.columns, ["id", "note", "data"]);
        assert.deepStrictEqual(rows.rows, [
          ["1", "a", '{"k":1}'],
          ["2", null, null],
        ]);

        const blocked = yield* service.query({
          url,
          sql: "delete from t3_fork_probe",
          allowWrites: false,
        });
        assert.strictEqual(blocked._tag, "Failed");

        const schema = yield* service.schema(url);
        assert.strictEqual(schema._tag, "Schema");
        if (schema._tag !== "Schema") return;
        const probe = schema.tables.find((table) => table.name === "t3_fork_probe");
        assert.deepStrictEqual(
          probe?.columns.map((column) => column.name),
          ["id", "note", "data"],
        );

        const child = schema.tables.find((table) => table.name === "t3_fork_probe_child");
        assert.deepStrictEqual(
          child?.foreignKeys?.map(({ column, refTable, refColumn }) => ({
            column,
            refTable,
            refColumn,
          })),
          [{ column: "probe_id", refTable: "t3_fork_probe", refColumn: "id" }],
        );

        yield* service.query({
          url,
          sql: "drop table t3_fork_probe_child; drop table t3_fork_probe",
          allowWrites: true,
        });
      }).pipe(Effect.provide(TestLayer)),
    );
  });
});

describe("splitSqlStatements", () => {
  it("splits on top-level semicolons only", () => {
    assert.deepStrictEqual(
      splitSqlStatements(`
        select ';' as a; -- a comment; still a comment
        select "we;ird" from t /* ; */;
        create function f() returns int as $body$ select 1; $body$ language sql;
        select 'it''s; fine'
      `),
      [
        "select ';' as a",
        '-- a comment; still a comment\n        select "we;ird" from t /* ; */',
        "create function f() returns int as $body$ select 1; $body$ language sql",
        "select 'it''s; fine'",
      ],
    );
    assert.deepStrictEqual(splitSqlStatements(" ; ;"), []);
  });
});
