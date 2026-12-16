import type { DatabaseQueryResult, DatabaseTable } from "@t3tools/contracts";

/** Head nouns of a table that holds people who sign in (English and Portuguese). */
const USER_WORDS = new Set([
  "user",
  "users",
  "account",
  "accounts",
  "member",
  "members",
  "person",
  "people",
  "persons",
  "customer",
  "customers",
  "usuario",
  "usuarios",
  "pessoa",
  "pessoas",
  "cliente",
  "clientes",
  "membro",
  "membros",
  "conta",
  "contas",
]);

/** Words in the name of a table that grants or scopes access. */
const ACCESS_WORDS = new Set([
  "role",
  "roles",
  "permission",
  "permissions",
  "group",
  "groups",
  "membership",
  "memberships",
  "member",
  "members",
  "access",
  "accesses",
  "grant",
  "grants",
  "privilege",
  "privileges",
  "profile",
  "profiles",
  "team",
  "teams",
  "tenant",
  "tenants",
  "organization",
  "organizations",
  "org",
  "orgs",
  "company",
  "companies",
  "workspace",
  "workspaces",
  "scope",
  "scopes",
  "acl",
  "acls",
  "policy",
  "policies",
  "assignment",
  "assignments",
  "perfil",
  "perfis",
  "papel",
  "papeis",
  "permissao",
  "permissoes",
  "grupo",
  "grupos",
  "empresa",
  "empresas",
  "acesso",
  "acessos",
]);

const LABEL_COLUMNS = [
  "name",
  "title",
  "label",
  "slug",
  "code",
  "key",
  "display_name",
  "nome",
  "descricao",
  "description",
];

const TEXT_TYPE = /char|text|citext|name/i;
const BOOLEAN_TYPE = /^bool/i;
const TIME_TYPE = /timestamp|date/i;

/** `userRoles` and `user_roles` both become `["user", "roles"]`. */
export const nameTokens = (name: string) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token !== "");

const columnNames = (table: DatabaseTable) => table.columns.map((column) => column.name);

export const tableKey = (table: { readonly schema: string; readonly name: string }) =>
  `${table.schema}.${table.name}`;

const isTextColumn = (table: DatabaseTable, name: string) =>
  TEXT_TYPE.test(table.columns.find((column) => column.name === name)?.type ?? "");

const isEmailColumn = (name: string) => {
  const tokens = nameTokens(name);
  return tokens.includes("email") || tokens.includes("mail");
};

const isUsernameColumn = (name: string) => {
  const joined = nameTokens(name).join("_");
  return ["username", "user_name", "login", "handle", "nickname", "apelido"].includes(joined);
};

const isPersonNameColumn = (name: string) => {
  const joined = nameTokens(name).join("_");
  return /^(name|nome|full_name|first_name|last_name|display_name|given_name|family_name|nome_completo|sobrenome)$/.test(
    joined,
  );
};

export type IdentityKind = "email" | "username" | "name";

export const identityKind = (name: string): IdentityKind | null =>
  isEmailColumn(name)
    ? "email"
    : isUsernameColumn(name)
      ? "username"
      : isPersonNameColumn(name)
        ? "name"
        : null;

const STATUS_TOKENS = new Set([
  "active",
  "enabled",
  "disabled",
  "blocked",
  "locked",
  "banned",
  "suspended",
  "deleted",
  "deactivated",
  "archived",
  "status",
  "verified",
  "confirmed",
  "ativo",
  "ativa",
  "inativo",
  "bloqueado",
  "excluido",
  "situacao",
]);

export const isStatusColumn = (name: string) => {
  const tokens = nameTokens(name);
  const joined = tokens.join("_");
  return (
    tokens.some((token) => STATUS_TOKENS.has(token)) ||
    /last_(login|sign_in|signin|seen|access)/.test(joined) ||
    /ultimo_(login|acesso)/.test(joined)
  );
};

/** Whether setting this column marks the user inactive, and the value that does it. */
const deactivation = (table: DatabaseTable, name: string): string | null => {
  const type = table.columns.find((column) => column.name === name)?.type ?? "";
  const tokens = nameTokens(name);
  if (BOOLEAN_TYPE.test(type)) {
    if (tokens.some((token) => ["active", "enabled", "ativo", "ativa"].includes(token))) {
      return "false";
    }
    if (
      tokens.some((token) =>
        ["disabled", "blocked", "locked", "banned", "suspended", "deleted", "inativo"].includes(
          token,
        ),
      )
    ) {
      return "true";
    }
    return null;
  }
  if (
    TIME_TYPE.test(type) &&
    tokens.some((token) =>
      ["deleted", "deactivated", "disabled", "blocked", "locked", "banned", "suspended"].includes(
        token,
      ),
    )
  ) {
    return "now()";
  }
  return null;
};

export type StatusTone = "good" | "bad" | "neutral";

/** How a status cell reads at a glance: an active user is good, a blocked or deleted one is bad. */
export const statusTone = (name: string, value: string | null): StatusTone => {
  const tokens = nameTokens(name);
  const positive = tokens.some((token) =>
    ["active", "enabled", "verified", "confirmed", "ativo", "ativa"].includes(token),
  );
  const negative = tokens.some((token) =>
    [
      "disabled",
      "blocked",
      "locked",
      "banned",
      "suspended",
      "deleted",
      "deactivated",
      "archived",
      "inativo",
      "bloqueado",
      "excluido",
    ].includes(token),
  );
  if (!positive && !negative) return "neutral";
  if (value === null) return positive ? "neutral" : "good";
  const truthy = /^(t|true|1|y|yes|s|sim)$/i.test(value);
  const falsy = /^(f|false|0|n|no|nao|não)$/i.test(value);
  if (positive) return truthy ? "good" : falsy ? "bad" : "neutral";
  // A timestamp in deleted_at and the like means it happened.
  return falsy ? "good" : "bad";
};

interface Relation {
  /** Column on `table` holding the value. */
  readonly column: string;
  readonly target: DatabaseTable;
  readonly targetColumn: string;
  /** A human column of `target` to show next to the id, when one exists. */
  readonly labelColumn: string | null;
}

export interface AccessTable {
  readonly table: DatabaseTable;
  /** `table.userColumn` points at `users.userKeyColumn`. */
  readonly userColumn: string;
  readonly userKeyColumn: string;
  readonly references: ReadonlyArray<Relation>;
}

export interface AccessModel {
  readonly users: DatabaseTable;
  readonly keyColumn: string;
  readonly identityColumns: ReadonlyArray<string>;
  readonly statusColumns: ReadonlyArray<string>;
  /** Tables that grant the user access, by their foreign key to the users table. */
  readonly accessTables: ReadonlyArray<AccessTable>;
  /** Access the users table itself points at, like `users.role_id`. */
  readonly directReferences: ReadonlyArray<Relation>;
  /** Column and value that deactivate a user, when the table has one. */
  readonly deactivate: { readonly column: string; readonly value: string } | null;
  /** What the user gets through what they hold, like a role's permissions. */
  readonly inherited: ReadonlyArray<InheritedAccess>;
}

/**
 * A second hop: the user holds `via.target` (a role) and `grant` (role_permissions) gives that
 * role more access (permissions).
 */
export interface InheritedAccess {
  /** Where the held id lives: an access table's row, or the users table itself. */
  readonly source:
    | { readonly kind: "access"; readonly access: AccessTable }
    | { readonly kind: "direct" };
  readonly via: Relation;
  readonly grant: DatabaseTable;
  /** `grant.grantColumn` points at `via.target.via.targetColumn`. */
  readonly grantColumn: string;
  readonly references: ReadonlyArray<Relation>;
}

const findTable = (tables: ReadonlyArray<DatabaseTable>, schema: string, name: string) =>
  tables.find((table) => table.schema === schema && table.name === name);

const pointsAt = (table: DatabaseTable, target: DatabaseTable) =>
  (table.foreignKeys ?? []).filter(
    (key) => key.refSchema === target.schema && key.refTable === target.name,
  );

const labelColumn = (table: DatabaseTable) => {
  const names = columnNames(table);
  return (
    LABEL_COLUMNS.find((name) => names.includes(name) && isTextColumn(table, name)) ??
    names.find((name) => identityKind(name) !== null && isTextColumn(table, name)) ??
    null
  );
};

const relationTo = (
  tables: ReadonlyArray<DatabaseTable>,
  key: NonNullable<DatabaseTable["foreignKeys"]>[number],
): Relation | null => {
  const target = findTable(tables, key.refSchema, key.refTable);
  if (target === undefined) return null;
  return {
    column: key.column,
    target,
    targetColumn: key.refColumn,
    labelColumn: labelColumn(target),
  };
};

const isAccessName = (name: string) => nameTokens(name).some((token) => ACCESS_WORDS.has(token));

const userTableScore = (table: DatabaseTable, tables: ReadonlyArray<DatabaseTable>) => {
  const tokens = nameTokens(table.name);
  const head = tokens.at(-1) ?? "";
  if (!USER_WORDS.has(head)) return 0;
  const names = columnNames(table);
  const incoming = tables.filter(
    (other) => other !== table && pointsAt(other, table).length > 0,
  ).length;
  return (
    (tokens.length === 1 ? 3 : 2) +
    (names.some(isEmailColumn) ? 4 : 0) +
    (names.some((name) => identityKind(name) !== null) ? 1 : 0) +
    Math.min(incoming, 3)
  );
};

/** Picks the users table and the tables that grant its rows access, from names and relations. */
export const detectAccessModel = (tables: ReadonlyArray<DatabaseTable>): AccessModel | null => {
  let users: DatabaseTable | null = null;
  let best = 0;
  for (const table of tables) {
    const score = userTableScore(table, tables);
    if (score > best) {
      best = score;
      users = table;
    }
  }
  if (users === null) return null;
  const usersTable = users;
  const names = columnNames(usersTable);

  const accessTables: Array<AccessTable> = [];
  for (const table of tables) {
    if (table === usersTable) continue;
    const toUsers = pointsAt(table, usersTable);
    const userKey = toUsers[0];
    if (userKey === undefined) continue;
    const others = (table.foreignKeys ?? []).filter(
      (key) => !(key.refSchema === usersTable.schema && key.refTable === usersTable.name),
    );
    const tokens = nameTokens(table.name);
    const linksUsers = tokens.some((token) => USER_WORDS.has(token)) && others.length > 0;
    if (!isAccessName(table.name) && !linksUsers) continue;
    accessTables.push({
      table,
      userColumn: userKey.column,
      userKeyColumn: userKey.refColumn,
      references: others.flatMap((key) => relationTo(tables, key) ?? []),
    });
  }

  const directReferences = (usersTable.foreignKeys ?? []).flatMap((key) => {
    const relation = relationTo(tables, key);
    return relation !== null && isAccessName(relation.target.name) ? [relation] : [];
  });

  const referenced = accessTables.map((access) => access.userKeyColumn);
  const keyColumn =
    referenced.find((name) => names.includes(name)) ??
    (names.includes("id") ? "id" : (names.find((name) => /id$/i.test(name)) ?? names[0] ?? "id"));

  const statusColumns = names.filter(isStatusColumn);
  const deactivateColumn = statusColumns.find((name) => deactivation(usersTable, name) !== null);

  const holders: Array<{ source: InheritedAccess["source"]; via: Relation }> = [
    ...accessTables.flatMap((access) =>
      access.references.map((via) => ({ source: { kind: "access" as const, access }, via })),
    ),
    ...directReferences.map((via) => ({ source: { kind: "direct" as const }, via })),
  ];
  const usedTables = new Set([usersTable, ...accessTables.map((access) => access.table)]);
  const inherited: Array<InheritedAccess> = [];
  for (const { source, via } of holders) {
    for (const grant of tables) {
      if (usedTables.has(grant) || grant === via.target) continue;
      const toHeld = pointsAt(grant, via.target).find((key) => key.refColumn === via.targetColumn);
      if (toHeld === undefined) continue;
      const references = (grant.foreignKeys ?? [])
        .filter((key) => key !== toHeld)
        .flatMap((key) => {
          const relation = relationTo(tables, key);
          return relation !== null && relation.target !== usersTable ? [relation] : [];
        });
      if (references.length === 0) continue;
      inherited.push({ source, via, grant, grantColumn: toHeld.column, references });
    }
  }

  return {
    users: usersTable,
    keyColumn,
    identityColumns: names.filter(
      (name) => identityKind(name) !== null && isTextColumn(usersTable, name),
    ),
    statusColumns,
    accessTables,
    directReferences,
    inherited,
    deactivate:
      deactivateColumn === undefined
        ? null
        : { column: deactivateColumn, value: deactivation(usersTable, deactivateColumn) ?? "" },
  };
};

export const quoteIdentifier = (name: string) => `"${name.replaceAll('"', '""')}"`;

export const qualifiedName = (table: { readonly schema: string; readonly name: string }) =>
  `${quoteIdentifier(table.schema)}.${quoteIdentifier(table.name)}`;

/** A string literal; Postgres reads an untyped literal as the column's own type. */
export const sqlLiteral = (value: string) => `'${value.replaceAll("'", "''")}'`;

/** `%` and `_` match themselves; used with `ESCAPE '\'`. */
export const likePattern = (term: string) =>
  `%${term.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_")}%`;

export const USER_SEARCH_LIMIT = 50;
export const RELATED_ROWS_LIMIT = 100;

const equals = (column: string, value: string | null) =>
  value === null
    ? `${quoteIdentifier(column)} IS NULL`
    : `${quoteIdentifier(column)} = ${sqlLiteral(value)}`;

export const searchUsersSql = (model: AccessModel, term: string) => {
  const text = term.trim();
  const columns = model.identityColumns.length > 0 ? model.identityColumns : [model.keyColumn];
  const where =
    text === ""
      ? ""
      : ` WHERE ${columns
          .map(
            (column) =>
              `${quoteIdentifier(column)}::text ILIKE ${sqlLiteral(likePattern(text))} ESCAPE '\\'`,
          )
          .join(" OR ")}`;
  const order = model.identityColumns[0] ?? model.keyColumn;
  return `SELECT * FROM ${qualifiedName(model.users)}${where} ORDER BY ${quoteIdentifier(order)} LIMIT ${USER_SEARCH_LIMIT}`;
};

export const accessRowsSql = (access: AccessTable, userKeyValue: string) => {
  const joins = access.references.map((relation, index) => ({
    alias: `r${index + 1}`,
    relation,
  }));
  const labels = joins.flatMap(({ alias, relation }) =>
    relation.labelColumn === null
      ? []
      : [
          `${alias}.${quoteIdentifier(relation.labelColumn)} AS ${quoteIdentifier(`${relation.target.name}.${relation.labelColumn}`)}`,
        ],
  );
  const joinSql = joins
    .map(
      ({ alias, relation }) =>
        ` LEFT JOIN ${qualifiedName(relation.target)} ${alias} ON ${alias}.${quoteIdentifier(relation.targetColumn)} = a.${quoteIdentifier(relation.column)}`,
    )
    .join("");
  return `SELECT ${["a.*", ...labels].join(", ")} FROM ${qualifiedName(access.table)} a${joinSql} WHERE a.${quoteIdentifier(access.userColumn)} = ${sqlLiteral(userKeyValue)} LIMIT ${RELATED_ROWS_LIMIT}`;
};

/** Rows of `inherited.grant` for everything the user holds through `inherited.via`. */
export const inheritedRowsSql = (
  model: AccessModel,
  inherited: InheritedAccess,
  user: ReadonlyMap<string, string | null>,
) => {
  const { source, via } = inherited;
  let held: string;
  if (source.kind === "access") {
    const value = user.get(source.access.userKeyColumn);
    if (value === undefined || value === null) return null;
    held = `SELECT h.${quoteIdentifier(via.column)} FROM ${qualifiedName(source.access.table)} h WHERE h.${quoteIdentifier(source.access.userColumn)} = ${sqlLiteral(value)}`;
  } else {
    const value = user.get(model.keyColumn);
    if (value === undefined || value === null) return null;
    held = `SELECT h.${quoteIdentifier(via.column)} FROM ${qualifiedName(model.users)} h WHERE h.${quoteIdentifier(model.keyColumn)} = ${sqlLiteral(value)}`;
  }
  const joins = inherited.references.map((relation, index) => ({
    alias: `r${index + 1}`,
    relation,
  }));
  const labels = joins.flatMap(({ alias, relation }) =>
    relation.labelColumn === null
      ? []
      : [
          `${alias}.${quoteIdentifier(relation.labelColumn)} AS ${quoteIdentifier(`${relation.target.name}.${relation.labelColumn}`)}`,
        ],
  );
  const viaLabel =
    via.labelColumn === null
      ? []
      : [
          `v.${quoteIdentifier(via.labelColumn)} AS ${quoteIdentifier(`${via.target.name}.${via.labelColumn}`)}`,
        ];
  const joinSql = [
    ` LEFT JOIN ${qualifiedName(via.target)} v ON v.${quoteIdentifier(via.targetColumn)} = g.${quoteIdentifier(inherited.grantColumn)}`,
    ...joins.map(
      ({ alias, relation }) =>
        ` LEFT JOIN ${qualifiedName(relation.target)} ${alias} ON ${alias}.${quoteIdentifier(relation.targetColumn)} = g.${quoteIdentifier(relation.column)}`,
    ),
  ].join("");
  return `SELECT ${[...viaLabel, ...labels, "g.*"].join(", ")} FROM ${qualifiedName(inherited.grant)} g${joinSql} WHERE g.${quoteIdentifier(inherited.grantColumn)} IN (${held}) LIMIT ${RELATED_ROWS_LIMIT}`;
};

export const directRowsSql = (relation: Relation, value: string) =>
  `SELECT * FROM ${qualifiedName(relation.target)} WHERE ${quoteIdentifier(relation.targetColumn)} = ${sqlLiteral(value)} LIMIT ${RELATED_ROWS_LIMIT}`;

/** A row of an access table as a template that removes it; the Access view never runs it. */
export const revokeSql = (access: AccessTable, row: ReadonlyMap<string, string | null>) => {
  const names = columnNames(access.table);
  const id = names.includes("id") ? row.get("id") : undefined;
  const conditions =
    id !== undefined && id !== null
      ? [equals("id", id)]
      : [access.userColumn, ...access.references.map((relation) => relation.column)].map((column) =>
          equals(column, row.get(column) ?? null),
        );
  return `DELETE FROM ${qualifiedName(access.table)} WHERE ${conditions.join(" AND ")};`;
};

export const deactivateSql = (model: AccessModel, user: ReadonlyMap<string, string | null>) => {
  const key = user.get(model.keyColumn);
  if (model.deactivate === null || key === undefined || key === null) return null;
  return `UPDATE ${qualifiedName(model.users)} SET ${quoteIdentifier(model.deactivate.column)} = ${model.deactivate.value} WHERE ${equals(model.keyColumn, key)};`;
};

/** Result rows keyed by column, for a picked user or related row. */
export const resultRecords = (
  result: DatabaseQueryResult,
): ReadonlyArray<ReadonlyMap<string, string | null>> =>
  result._tag === "Rows"
    ? result.rows.map(
        (row) => new Map(result.columns.map((column, index) => [column, row[index] ?? null])),
      )
    : [];

type RowRecord = ReadonlyMap<string, string | null>;

/** Row ids and audit stamps belong to the row, not to the access it grants. */
const ROW_OWN_COLUMN =
  /^(id|uuid|created_at|updated_at|inserted_at|modified_at|createdat|updatedat|insertedat|modifiedat|criado_em|atualizado_em)$/i;

/** Columns copied when one user's grant is given to another: all but the user and the row's own. */
export const copiedColumns = (access: AccessTable) => {
  const references = new Set(access.references.map((relation) => relation.column));
  return columnNames(access.table).filter(
    (name) => name !== access.userColumn && (references.has(name) || !ROW_OWN_COLUMN.test(name)),
  );
};

/** What tells two grants apart: what the row points at, or every copied column when nothing. */
export const grantKeyColumns = (access: AccessTable) =>
  access.references.length > 0
    ? access.references.map((relation) => relation.column)
    : copiedColumns(access);

const grantKey = (access: AccessTable, row: RowRecord) =>
  JSON.stringify(grantKeyColumns(access).map((column) => row.get(column) ?? null));

/** A grant as people read it, like `admin` for a role, from the labels `accessRowsSql` adds. */
export const grantLabel = (access: AccessTable, row: RowRecord) =>
  access.references.length > 0
    ? access.references
        .map(
          (relation) =>
            (relation.labelColumn === null
              ? null
              : row.get(`${relation.target.name}.${relation.labelColumn}`)) ??
            row.get(relation.column) ??
            "NULL",
        )
        .join(" · ")
    : grantKeyColumns(access)
        .map((column) => `${column}=${row.get(column) ?? "NULL"}`)
        .join(", ");

export interface GrantDiff {
  /** The source has these and the target does not. */
  readonly add: ReadonlyArray<RowRecord>;
  /** The target has these and the source does not. */
  readonly remove: ReadonlyArray<RowRecord>;
  readonly same: number;
}

export const diffGrants = (
  access: AccessTable,
  source: ReadonlyArray<RowRecord>,
  target: ReadonlyArray<RowRecord>,
): GrantDiff => {
  const unique = (rows: ReadonlyArray<RowRecord>) =>
    new Map(rows.map((row) => [grantKey(access, row), row]));
  const from = unique(source);
  const to = unique(target);
  return {
    add: [...from].filter(([key]) => !to.has(key)).map(([, row]) => row),
    remove: [...to].filter(([key]) => !from.has(key)).map(([, row]) => row),
    same: [...from.keys()].filter((key) => to.has(key)).length,
  };
};

const oneLine = (text: string) => text.replaceAll(/\s+/g, " ").trim();

/**
 * A script that gives `target` the same access as `source`: inserts the grants it lacks, removes
 * the ones `source` lacks when asked, and copies what the users table points at. It works on the
 * rows as they are when it runs, so it is safe to run again. The Access view never runs it.
 */
export const copyAccessSql = (
  model: AccessModel,
  source: RowRecord,
  target: RowRecord,
  options: {
    readonly removeExtra: boolean;
    readonly sourceLabel: string;
    readonly targetLabel: string;
  },
) => {
  const parts: Array<string> = [];
  for (const access of model.accessTables) {
    const from = source.get(access.userKeyColumn);
    const to = target.get(access.userKeyColumn);
    if (from === undefined || from === null || to === undefined || to === null) continue;
    const name = qualifiedName(access.table);
    const user = quoteIdentifier(access.userColumn);
    const columns = copiedColumns(access);
    const matches = (outer: string, inner: string) =>
      grantKeyColumns(access)
        .map(
          (column) =>
            ` AND ${inner}.${quoteIdentifier(column)} IS NOT DISTINCT FROM ${outer}.${quoteIdentifier(column)}`,
        )
        .join("");
    parts.push(
      [
        `-- ${tableKey(access.table)}: add what ${oneLine(options.sourceLabel)} has`,
        `INSERT INTO ${name} (${[user, ...columns.map(quoteIdentifier)].join(", ")})`,
        `SELECT ${[sqlLiteral(to), ...columns.map((column) => `s.${quoteIdentifier(column)}`)].join(", ")}`,
        `FROM ${name} s`,
        `WHERE s.${user} = ${sqlLiteral(from)}`,
        `  AND NOT EXISTS (SELECT 1 FROM ${name} t WHERE t.${user} = ${sqlLiteral(to)}${matches("s", "t")});`,
      ].join("\n"),
    );
    if (options.removeExtra) {
      parts.push(
        [
          `-- ${tableKey(access.table)}: remove what ${oneLine(options.sourceLabel)} does not have`,
          `DELETE FROM ${name} t`,
          `WHERE t.${user} = ${sqlLiteral(to)}`,
          `  AND NOT EXISTS (SELECT 1 FROM ${name} s WHERE s.${user} = ${sqlLiteral(from)}${matches("t", "s")});`,
        ].join("\n"),
      );
    }
  }
  const from = source.get(model.keyColumn);
  const to = target.get(model.keyColumn);
  if (model.directReferences.length > 0 && from != null && to != null) {
    const name = qualifiedName(model.users);
    const key = quoteIdentifier(model.keyColumn);
    parts.push(
      [
        `-- ${tableKey(model.users)}: ${model.directReferences.map((relation) => relation.column).join(", ")}`,
        `UPDATE ${name} d SET ${model.directReferences
          .map(
            (relation) =>
              `${quoteIdentifier(relation.column)} = s.${quoteIdentifier(relation.column)}`,
          )
          .join(", ")}`,
        `FROM ${name} s`,
        `WHERE s.${key} = ${sqlLiteral(from)} AND d.${key} = ${sqlLiteral(to)};`,
      ].join("\n"),
    );
  }
  if (parts.length === 0) return null;
  return [
    `-- Gives ${oneLine(options.targetLabel)} the same access as ${oneLine(options.sourceLabel)}.`,
    "BEGIN;",
    ...parts,
    "COMMIT;",
  ].join("\n\n");
};
