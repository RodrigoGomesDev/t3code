import { describe, expect, it } from "vite-plus/test";

import {
  apiClientPrompt,
  ASK_AI_TYPES_CHARS,
  ASK_AI_BODY_CHARS,
  ASK_AI_TABLE_ROWS,
  databaseResultPrompt,
  httpResponsePrompt,
  logsPrompt,
  markdownTable,
  userAccessPrompt,
} from "./askAi.logic";

describe("ask AI drafts", () => {
  it("builds a Markdown table that escapes pipes and caps the rows", () => {
    const rows = Array.from({ length: ASK_AI_TABLE_ROWS + 5 }, (_, index) => [`${index}`, null]);
    const table = markdownTable(["id", "note"], [["1", "a|b\nc"], ...rows]);
    const lines = table.split("\n");
    expect(lines[0]).toBe("| id | note |");
    expect(lines[2]).toBe("| 1 | a\\|b c |");
    expect(lines[3]).toBe("| 0 | NULL |");
    expect(lines).toHaveLength(2 + ASK_AI_TABLE_ROWS);
  });

  it("describes a query result with its SQL, row count and tools", () => {
    const prompt = databaseResultPrompt({
      envName: "production",
      readOnly: true,
      databaseId: "api:DATABASE_URL",
      databaseLabel: "api",
      sql: "select id from users",
      result: {
        _tag: "Rows",
        columns: ["id"],
        rows: [["1"], ["2"]],
        rowCount: 2,
        truncated: false,
        durationMs: 3,
      },
    });
    expect(prompt).toContain("`production` environment");
    expect(prompt).toContain("```sql\nselect id from users\n```");
    expect(prompt).toContain("It returned 2 rows.");
    expect(prompt).toContain("| 2 |");
    expect(prompt).toContain("`kov_db_query`");
    expect(prompt).toContain("read-only");
  });

  it("cuts a long response body and never includes the token", () => {
    const prompt = httpResponsePrompt({
      envName: "local",
      repo: "api",
      baseUrl: "http://localhost:3333/",
      method: "GET",
      path: "/users",
      requestBody: "",
      sentToken: true,
      result: {
        _tag: "Response",
        status: 200,
        headers: [],
        body: "x".repeat(ASK_AI_BODY_CHARS + 100),
        bodyBytes: ASK_AI_BODY_CHARS + 100,
        bodyTruncated: false,
        durationMs: 12,
      },
    });
    expect(prompt).toContain("GET /users");
    expect(prompt).toContain("Base URL: http://localhost:3333\n");
    expect(prompt).toContain("Status: 200 (12 ms)");
    expect(prompt).toContain("not included here");
    expect(prompt).not.toContain("x".repeat(ASK_AI_BODY_CHARS + 1));
    expect(prompt).toContain("`kov_http_request`");
  });

  it("summarizes a user's identity and access sections", () => {
    const prompt = userAccessPrompt({
      envName: "staging",
      readOnly: false,
      databaseId: "api:DATABASE_URL",
      databaseLabel: "api",
      usersTable: "public.users",
      identity: [
        ["id", "7"],
        ["email", "ana@example.com"],
      ],
      sections: [
        {
          title: "public.user_roles",
          result: {
            _tag: "Rows",
            columns: ["role"],
            rows: [["admin"]],
            rowCount: 1,
            truncated: false,
            durationMs: 1,
          },
        },
        { title: "public.memberships", result: { _tag: "Failed", message: "denied" } },
      ],
    });
    expect(prompt).toContain("- email: ana@example.com");
    expect(prompt).toContain("- public.user_roles: 1 row");
    expect(prompt).toContain("| admin |");
    expect(prompt).toContain("- public.memberships: failed (denied)");
    expect(prompt).not.toContain("read-only");
  });

  it("asks for a frontend client with the routes and a capped copy of the types", () => {
    const prompt = apiClientPrompt({
      repo: "api",
      routes: ["GET /users/{id}"],
      typeScript: "export interface User {}\n",
    });
    expect(prompt).toContain("- `GET /users/{id}`");
    expect(prompt).toContain("```ts\nexport interface User {}\n```");
    const long = apiClientPrompt({
      repo: "api",
      routes: [],
      typeScript: "x".repeat(ASK_AI_TYPES_CHARS + 10),
    });
    expect(long).toContain("cut off");
  });
});

describe("logs draft", () => {
  it("lists the newest events oldest first and names the filter", () => {
    const events = Array.from({ length: 100 }, (_, index) => ({
      timestamp: Date.UTC(2026, 0, 1, 0, 0, 100 - index),
      message: `line ${100 - index}`,
    }));
    const prompt = logsPrompt({
      envName: "production",
      logGroup: "/ecs/api",
      filterPattern: "ERROR",
      minutes: 60,
      events,
    });
    expect(prompt).toContain("`/ecs/api`");
    expect(prompt).toContain("filter pattern `ERROR`");
    expect(prompt).toContain("The 80 most recent of 100 events");
    expect(prompt.indexOf("line 21")).toBeLessThan(prompt.indexOf("line 100"));
    expect(prompt).not.toContain("line 20\n");
  });
});
