import type { DatabaseTable } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  accessRowsSql,
  copiedColumns,
  copyAccessSql,
  deactivateSql,
  detectAccessModel,
  diffGrants,
  directRowsSql,
  grantLabel,
  inheritedRowsSql,
  likePattern,
  nameTokens,
  resultRecords,
  revokeSql,
  searchUsersSql,
  sqlLiteral,
  statusTone,
} from "./access.logic";

const table = (
  name: string,
  columns: ReadonlyArray<readonly [string, string]>,
  foreignKeys: ReadonlyArray<readonly [string, string, string]> = [],
  schema = "public",
): DatabaseTable => ({
  schema,
  name,
  columns: columns.map(([column, type]) => ({ name: column, type })),
  foreignKeys: foreignKeys.map(([column, refTable, refColumn]) => ({
    name: `${name}_${column}_fkey`,
    column,
    refSchema: "public",
    refTable,
    refColumn,
  })),
});

const users = table(
  "users",
  [
    ["id", "integer"],
    ["email", "character varying"],
    ["full_name", "text"],
    ["is_active", "boolean"],
    ["last_login_at", "timestamp with time zone"],
    ["plan_id", "integer"],
  ],
  [["plan_id", "plans", "id"]],
);
const roles = table("roles", [
  ["id", "integer"],
  ["name", "text"],
]);
const userRoles = table(
  "user_roles",
  [
    ["user_id", "integer"],
    ["role_id", "integer"],
  ],
  [
    ["user_id", "users", "id"],
    ["role_id", "roles", "id"],
  ],
);
const companies = table("companies", [
  ["id", "uuid"],
  ["title", "text"],
]);
const companyUser = table(
  "company_user",
  [
    ["id", "bigint"],
    ["user_id", "integer"],
    ["company_id", "uuid"],
  ],
  [
    ["user_id", "users", "id"],
    ["company_id", "companies", "id"],
  ],
);
const orders = table(
  "orders",
  [
    ["id", "integer"],
    ["user_id", "integer"],
  ],
  [["user_id", "users", "id"]],
);
const sessions = table(
  "user_sessions",
  [
    ["id", "integer"],
    ["user_id", "integer"],
  ],
  [["user_id", "users", "id"]],
);
const plans = table("plans", [
  ["id", "integer"],
  ["name", "text"],
]);

const all = [roles, userRoles, users, companies, companyUser, orders, sessions, plans];

describe("detectAccessModel", () => {
  it("finds the users table, its identity and status columns and access tables", () => {
    const model = detectAccessModel(all);
    expect(model?.users.name).toBe("users");
    expect(model?.keyColumn).toBe("id");
    expect(model?.identityColumns).toEqual(["email", "full_name"]);
    expect(model?.statusColumns).toEqual(["is_active", "last_login_at"]);
    expect(model?.deactivate).toEqual({ column: "is_active", value: "false" });
    expect(model?.accessTables.map((access) => access.table.name)).toEqual([
      "user_roles",
      "company_user",
    ]);
    const [rolesAccess, companyAccess] = model?.accessTables ?? [];
    expect(rolesAccess?.references.map((relation) => relation.target.name)).toEqual(["roles"]);
    expect(rolesAccess?.references[0]?.labelColumn).toBe("name");
    expect(companyAccess?.references[0]?.labelColumn).toBe("title");
    // plans is not named like access, so a users.plan_id is not shown as access.
    expect(model?.directReferences).toEqual([]);
  });

  it("prefers the table with an email column and shows direct role references", () => {
    const members = table("members", [
      ["id", "integer"],
      ["nickname", "text"],
    ]);
    const accounts = table(
      "accounts",
      [
        ["id", "uuid"],
        ["e_mail", "citext"],
        ["deleted_at", "timestamp without time zone"],
        ["role_id", "integer"],
      ],
      [["role_id", "roles", "id"]],
    );
    const model = detectAccessModel([members, accounts, roles]);
    expect(model?.users.name).toBe("accounts");
    expect(model?.identityColumns).toEqual(["e_mail"]);
    expect(model?.deactivate).toEqual({ column: "deleted_at", value: "now()" });
    expect(model?.directReferences.map((relation) => relation.target.name)).toEqual(["roles"]);
  });

  it("returns null without a users-like table", () => {
    expect(detectAccessModel([roles, plans, orders])).toBeNull();
    expect(detectAccessModel([])).toBeNull();
  });

  it("splits camelCase and snake_case names", () => {
    expect(nameTokens("userRoles")).toEqual(["user", "roles"]);
    expect(nameTokens("tb_Usuario")).toEqual(["tb", "usuario"]);
  });
});

describe("access SQL", () => {
  const model = detectAccessModel(all);
  if (model === null) throw new Error("model");
  const [rolesAccess, companyAccess] = model.accessTables;
  if (rolesAccess === undefined || companyAccess === undefined) throw new Error("access");

  it("escapes literals and like wildcards", () => {
    expect(sqlLiteral("o'hara")).toBe("'o''hara'");
    expect(likePattern("50%_a\\b")).toBe("%50\\%\\_a\\\\b%");
  });

  it("searches identity columns case-insensitively", () => {
    expect(searchUsersSql(model, " O'Hara% ")).toBe(
      `SELECT * FROM "public"."users" WHERE "email"::text ILIKE '%O''Hara\\%%' ESCAPE '\\' OR "full_name"::text ILIKE '%O''Hara\\%%' ESCAPE '\\' ORDER BY "email" LIMIT 50`,
    );
    expect(searchUsersSql(model, "")).toBe(
      `SELECT * FROM "public"."users" ORDER BY "email" LIMIT 50`,
    );
  });

  it("joins access rows to the names of what they grant", () => {
    expect(accessRowsSql(rolesAccess, "7")).toBe(
      `SELECT a.*, r1."name" AS "roles.name" FROM "public"."user_roles" a LEFT JOIN "public"."roles" r1 ON r1."id" = a."role_id" WHERE a."user_id" = '7' LIMIT 100`,
    );
    const direct = detectAccessModel([
      roles,
      table("users", [["role_id", "integer"]], [["role_id", "roles", "id"]]),
    ])?.directReferences[0];
    expect(direct && directRowsSql(direct, "2")).toBe(
      `SELECT * FROM "public"."roles" WHERE "id" = '2' LIMIT 100`,
    );
  });

  it("builds revoke and deactivate templates", () => {
    expect(
      revokeSql(
        rolesAccess,
        new Map<string, string | null>([
          ["user_id", "7"],
          ["role_id", "3"],
          ["roles.name", "admin"],
        ]),
      ),
    ).toBe(`DELETE FROM "public"."user_roles" WHERE "user_id" = '7' AND "role_id" = '3';`);
    expect(
      revokeSql(
        companyAccess,
        new Map<string, string | null>([
          ["id", "12"],
          ["user_id", "7"],
        ]),
      ),
    ).toBe(`DELETE FROM "public"."company_user" WHERE "id" = '12';`);
    expect(deactivateSql(model, new Map([["id", "7"]]))).toBe(
      `UPDATE "public"."users" SET "is_active" = false WHERE "id" = '7';`,
    );
    expect(deactivateSql(model, new Map([["id", null]]))).toBeNull();
  });

  it("turns result rows into records", () => {
    const records = resultRecords({
      _tag: "Rows",
      columns: ["id", "email"],
      rows: [["1", null]],
      rowCount: 1,
      truncated: false,
      durationMs: 1,
    });
    expect(records[0]?.get("email")).toBeNull();
    expect(resultRecords({ _tag: "Failed", message: "x" })).toEqual([]);
  });
});

describe("statusTone", () => {
  it("reads active flags and deletion timestamps", () => {
    expect(statusTone("is_active", "true")).toBe("good");
    expect(statusTone("is_active", "false")).toBe("bad");
    expect(statusTone("blocked", "true")).toBe("bad");
    expect(statusTone("deleted_at", null)).toBe("good");
    expect(statusTone("deleted_at", "2026-01-01T00:00:00.000Z")).toBe("bad");
    expect(statusTone("last_login_at", "2026-01-01")).toBe("neutral");
  });
});

describe("inherited access", () => {
  const permissions = table("permissions", [
    ["id", "integer"],
    ["code", "text"],
  ]);
  const rolePermissions = table(
    "role_permissions",
    [
      ["role_id", "integer"],
      ["permission_id", "integer"],
    ],
    [
      ["role_id", "roles", "id"],
      ["permission_id", "permissions", "id"],
    ],
  );

  it("follows a role to the permissions it grants", () => {
    const model = detectAccessModel([users, roles, userRoles, permissions, rolePermissions]);
    expect(model?.inherited.map((item) => [item.via.target.name, item.grant.name])).toEqual([
      ["roles", "role_permissions"],
    ]);
    const inherited = model?.inherited[0];
    if (model == null || inherited === undefined) throw new Error("fixture");
    expect(inheritedRowsSql(model, inherited, new Map([["id", "7"]]))).toBe(
      `SELECT v."name" AS "roles.name", r1."code" AS "permissions.code", g.* FROM "public"."role_permissions" g LEFT JOIN "public"."roles" v ON v."id" = g."role_id" LEFT JOIN "public"."permissions" r1 ON r1."id" = g."permission_id" WHERE g."role_id" IN (SELECT h."role_id" FROM "public"."user_roles" h WHERE h."user_id" = '7') LIMIT 100`,
    );
  });

  it("finds nothing when the held table grants nothing further", () => {
    expect(detectAccessModel([users, roles, userRoles])?.inherited).toEqual([]);
  });
});

describe("copy access between users", () => {
  const record = (entries: Record<string, string | null>) => new Map(Object.entries(entries));
  const accounts = table(
    "accounts",
    [
      ["id", "integer"],
      ["email", "text"],
      ["role_id", "integer"],
    ],
    [["role_id", "roles", "id"]],
  );
  const grants = table(
    "account_roles",
    [
      ["id", "bigint"],
      ["account_id", "integer"],
      ["role_id", "integer"],
      ["expires_at", "timestamp"],
      ["created_at", "timestamp"],
    ],
    [
      ["account_id", "accounts", "id"],
      ["role_id", "roles", "id"],
    ],
  );
  const model = detectAccessModel([accounts, grants, roles]);
  const access = model?.accessTables[0];

  it("copies what a grant points at and its own data, not the row id or stamps", () => {
    expect(access === undefined ? [] : copiedColumns(access)).toEqual(["role_id", "expires_at"]);
  });

  it("compares grants by what they point at and labels them by name", () => {
    if (access === undefined) throw new Error("no access table");
    const row = (id: string, role: string, name: string) =>
      record({ id, account_id: "x", role_id: role, "roles.name": name });
    const diff = diffGrants(
      access,
      [row("1", "1", "admin"), row("2", "2", "sales")],
      [row("9", "2", "sales"), row("8", "3", "support")],
    );
    expect(diff.add.map((item) => grantLabel(access, item))).toEqual(["admin"]);
    expect(diff.remove.map((item) => grantLabel(access, item))).toEqual(["support"]);
    expect(diff.same).toBe(1);
  });

  it("writes one transaction that adds, optionally removes, and copies direct references", () => {
    if (model === null) throw new Error("no model");
    const source = record({ id: "1", email: "ana@example.com", role_id: "2" });
    const target = record({ id: "7", email: "bia@example.com", role_id: null });
    const sql = copyAccessSql(model, source, target, {
      removeExtra: true,
      sourceLabel: "ana@example.com",
      targetLabel: "bia@example.com",
    });
    expect(sql).toBe(
      [
        "-- Gives bia@example.com the same access as ana@example.com.",
        "BEGIN;",
        [
          "-- public.account_roles: add what ana@example.com has",
          'INSERT INTO "public"."account_roles" ("account_id", "role_id", "expires_at")',
          'SELECT \'7\', s."role_id", s."expires_at"',
          'FROM "public"."account_roles" s',
          "WHERE s.\"account_id\" = '1'",
          '  AND NOT EXISTS (SELECT 1 FROM "public"."account_roles" t WHERE t."account_id" = \'7\' AND t."role_id" IS NOT DISTINCT FROM s."role_id");',
        ].join("\n"),
        [
          "-- public.account_roles: remove what ana@example.com does not have",
          'DELETE FROM "public"."account_roles" t',
          "WHERE t.\"account_id\" = '7'",
          '  AND NOT EXISTS (SELECT 1 FROM "public"."account_roles" s WHERE s."account_id" = \'1\' AND s."role_id" IS NOT DISTINCT FROM t."role_id");',
        ].join("\n"),
        [
          "-- public.accounts: role_id",
          'UPDATE "public"."accounts" d SET "role_id" = s."role_id"',
          'FROM "public"."accounts" s',
          "WHERE s.\"id\" = '1' AND d.\"id\" = '7';",
        ].join("\n"),
        "COMMIT;",
      ].join("\n\n"),
    );
    expect(
      copyAccessSql(model, source, target, {
        removeExtra: false,
        sourceLabel: "a",
        targetLabel: "b",
      }),
    ).not.toContain("DELETE");
  });
});
