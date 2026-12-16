import type { DatabaseTable } from "@t3tools/contracts";
import { describe, expect, it } from "@effect/vitest";

import {
  buildSqlPrompt,
  buildTablePickPrompt,
  cleanSqlReply,
  parseTablePick,
  relevantTables,
} from "./sqlAssist.logic.ts";

const table = (
  name: string,
  columns: ReadonlyArray<string>,
  foreignKeys: DatabaseTable["foreignKeys"] = [],
): DatabaseTable => ({
  schema: "public",
  name,
  columns: columns.map((column) => ({ name: column, type: "character varying" })),
  foreignKeys,
});

const users = table(
  "users",
  ["id", "email", "clan_id"],
  [{ name: "fk", column: "clan_id", refSchema: "public", refTable: "clans", refColumn: "id" }],
);
const clans = table("clans", ["id", "name"]);
const webhooks = table("webhook_inbox_events", ["id", "payload"]);
const tables = [users, clans, webhooks];

describe("sqlAssist", () => {
  it("picks tables named in the SQL, then by name, then their foreign keys", () => {
    expect(relevantTables(tables, { request: "count", sql: "select * from users" })).toEqual([
      users,
      clans,
    ]);
    expect(relevantTables(tables, { request: "clan names", sql: "" })).toEqual([clans]);
    expect(relevantTables(tables, { request: "quantos alunos", sql: "" })).toEqual([]);
  });

  it("describes only the likely tables and keeps the prompt short", () => {
    const prompt = buildSqlPrompt({
      tables,
      request: "e-mail of users in a clan",
      sql: "",
      readOnly: true,
    });
    expect(prompt).toContain("Tables: users, clans, webhook_inbox_events");
    expect(prompt).toContain(
      "users(id varchar, email varchar, clan_id varchar) fk clan_id->clans.id",
    );
    expect(prompt).not.toContain("payload");
    expect(prompt).toContain("read-only");
    expect(prompt.endsWith("Request: e-mail of users in a clan")).toBe(true);
  });

  it("passes the failing SQL and its error", () => {
    const prompt = buildSqlPrompt({
      tables,
      request: "Fix it",
      sql: 'select * from users where email = "a@b.com"',
      error: 'column "a@b.com" does not exist',
      readOnly: false,
    });
    expect(prompt).toContain('Current SQL:\nselect * from users where email = "a@b.com"');
    expect(prompt).toContain('It failed with: column "a@b.com" does not exist');
  });

  it("picks tables from a short first reply and cleans the SQL reply", () => {
    expect(buildTablePickPrompt(tables, "quantos alunos")).toContain("Request: quantos alunos");
    expect(parseTablePick("users, public.clans, nope", tables)).toEqual([users, clans]);
    expect(cleanSqlReply("```sql\nselect 1;\n```")).toBe("select 1;");
    expect(cleanSqlReply(" select 2 ")).toBe("select 2");
  });
});
