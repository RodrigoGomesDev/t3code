import { describe, expect, it } from "vite-plus/test";

import { insertTemplate } from "./databasePanel.logic";

describe("insertTemplate", () => {
  it("fills placeholders by type, skips generated columns and marks foreign keys", () => {
    expect(
      insertTemplate({
        schema: "public",
        name: "orders",
        columns: [
          { name: "id", type: "integer" },
          { name: "user_id", type: "integer" },
          { name: "total", type: "numeric" },
          { name: "note", type: "text" },
          { name: "created_at", type: "timestamp with time zone" },
        ],
        foreignKeys: [
          {
            name: "orders_user_id_fkey",
            column: "user_id",
            refSchema: "public",
            refTable: "users",
            refColumn: "id",
          },
        ],
      }),
    ).toBe(
      [
        'insert into "public"."orders" ("user_id", "total", "note")',
        "values (",
        '  0, -- "user_id" integer → public.users(id)',
        '  0, -- "total"   numeric',
        "  'example' -- \"note\"    text",
        ")",
        "returning *;",
      ].join("\n"),
    );
  });

  it("uses default values when every column is generated", () => {
    expect(
      insertTemplate({ schema: "s", name: "t", columns: [{ name: "id", type: "uuid" }] }),
    ).toBe('insert into "s"."t" default values returning *;');
  });
});
