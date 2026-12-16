import type { DatabaseTable } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { applySqlCompletion, referencedTables, sqlCompletions } from "./sqlCompletion.logic";

const table = (name: string, columns: ReadonlyArray<string>): DatabaseTable => ({
  schema: "public",
  name,
  columns: columns.map((column) => ({ name: column, type: "text" })),
});
const users = table("users", ["id", "email", "user_type", "active"]);
const clans = table("clans", ["id", "name"]);
const tables = [users, clans, table("users_badges", ["user_id"])];

const labels = (sql: string, caret = sql.length) =>
  sqlCompletions(sql, caret, tables)?.items.map((item) => item.label) ?? null;

describe("sqlCompletions", () => {
  it("suggests tables after FROM and JOIN", () => {
    expect(labels("select * from us")).toEqual(["users", "users_badges"]);
    expect(labels("select * from users u join cl")).toEqual(["clans"]);
  });

  it("suggests the referenced tables' columns first, then keywords", () => {
    expect(labels("select * from users where em")).toEqual(["email"]);
    expect(labels("select * from users where a")).toEqual(["active", "and", "as", "asc"]);
    expect(labels("SELECT * FROM users WHERE A")).toContain("AND");
  });

  it("completes columns after an alias or table name and a dot", () => {
    expect(labels("select u. from users u", "select u.".length)).toEqual([
      "id",
      "email",
      "user_type",
      "active",
    ]);
    expect(labels("select clans.na")).toEqual(["name"]);
    expect(referencedTables("from users as u join clans c on", tables).get("c")).toBe(clans);
  });

  it("stays quiet inside strings, comments and after a complete name", () => {
    expect(labels("select * from users where email = 'us")).toBeNull();
    expect(labels("-- from us")).toBeNull();
    expect(labels("select * from users")).toEqual(["users_badges"]);
    expect(labels("select * from clans")).toBeNull();
  });

  it("replaces the typed word", () => {
    const sql = "select * from us where 1";
    const completion = sqlCompletions(sql, "select * from us".length, tables)!;
    expect(applySqlCompletion(sql, completion, "users")).toEqual({
      sql: "select * from users where 1",
      caret: "select * from users".length,
    });
  });
});
