import type { DatabaseTable } from "@t3tools/contracts";

/** Table, column and keyword suggestions for the word at the caret, from the loaded schema. */

export type SqlCompletionKind = "table" | "column" | "keyword";

export interface SqlCompletionItem {
  readonly label: string;
  readonly kind: SqlCompletionKind;
  /** The column's type or table, shown beside it. */
  readonly detail: string;
}

export interface SqlCompletion {
  /** The typed word's range, replaced on accept. */
  readonly start: number;
  readonly end: number;
  readonly items: ReadonlyArray<SqlCompletionItem>;
}

export const MAX_COMPLETIONS = 8;

const KEYWORDS = [
  "select",
  "from",
  "where",
  "and",
  "or",
  "not",
  "null",
  "is",
  "in",
  "like",
  "ilike",
  "between",
  "exists",
  "join",
  "left join",
  "inner join",
  "on",
  "group by",
  "order by",
  "having",
  "limit",
  "offset",
  "distinct",
  "count(*)",
  "as",
  "case",
  "when",
  "then",
  "else",
  "end",
  "asc",
  "desc",
  "now()",
  "coalesce",
  "insert into",
  "values",
  "update",
  "set",
  "delete from",
  "returning",
  "true",
  "false",
];

/** Words after which only a table makes sense. */
const TABLE_CONTEXT = /\b(from|join|into|update|table)\s+$/i;
const TABLE_REFERENCE = /\b(?:from|join|into|update)\s+("?[\w.]+"?)(?:\s+(?:as\s+)?(\w+))?/gi;
const NOT_ALIASES = new Set([
  "where",
  "on",
  "join",
  "left",
  "right",
  "inner",
  "outer",
  "full",
  "cross",
  "group",
  "order",
  "limit",
  "set",
  "values",
  "using",
  "natural",
]);

const unquote = (name: string) => name.replaceAll('"', "");

const findTable = (tables: ReadonlyArray<DatabaseTable>, name: string) => {
  const bare = unquote(name).toLowerCase();
  return tables.find(
    (table) =>
      table.name.toLowerCase() === bare || `${table.schema}.${table.name}`.toLowerCase() === bare,
  );
};

/** Tables the SQL names after FROM/JOIN/INTO/UPDATE, by name and by alias. */
export const referencedTables = (sql: string, tables: ReadonlyArray<DatabaseTable>) => {
  const byAlias = new Map<string, DatabaseTable>();
  for (const match of sql.matchAll(TABLE_REFERENCE)) {
    const table = findTable(tables, match[1] ?? "");
    if (table === undefined) continue;
    byAlias.set(table.name.toLowerCase(), table);
    const alias = match[2]?.toLowerCase();
    if (alias !== undefined && !NOT_ALIASES.has(alias)) byAlias.set(alias, table);
  }
  return byAlias;
};

const rank = <T extends { readonly label: string }>(items: ReadonlyArray<T>, typed: string) => {
  const lower = typed.toLowerCase();
  const starts = items.filter((item) => item.label.toLowerCase().startsWith(lower));
  const contains =
    lower.length >= 2
      ? items.filter(
          (item) =>
            !item.label.toLowerCase().startsWith(lower) && item.label.toLowerCase().includes(lower),
        )
      : [];
  return [...starts, ...contains].filter((item) => item.label.toLowerCase() !== lower);
};

const TYPE_NAMES: Record<string, string> = { "USER-DEFINED": "enum", ARRAY: "array" };

const columnsOf = (table: DatabaseTable): SqlCompletionItem[] =>
  table.columns.map((column) => ({
    label: column.name,
    kind: "column",
    detail: TYPE_NAMES[column.type] ?? column.type,
  }));

const tableItems = (tables: ReadonlyArray<DatabaseTable>): SqlCompletionItem[] =>
  tables.map((table) => ({
    label: table.schema === "public" ? table.name : `${table.schema}.${table.name}`,
    kind: "table",
    detail: `${table.columns.length}`,
  }));

export const sqlCompletions = (
  sql: string,
  caret: number,
  tables: ReadonlyArray<DatabaseTable>,
): SqlCompletion | null => {
  const before = sql.slice(0, caret);
  const word = /[\w.]*$/.exec(before)?.[0] ?? "";
  // Inside a quoted string or a comment, nothing to suggest.
  const line = before.slice(before.lastIndexOf("\n") + 1);
  if ((before.split("'").length - 1) % 2 === 1 || line.includes("--")) return null;

  const dot = word.lastIndexOf(".");
  if (dot !== -1) {
    const qualifier = word.slice(0, dot).toLowerCase();
    const typed = word.slice(dot + 1);
    const table = referencedTables(sql, tables).get(qualifier) ?? findTable(tables, qualifier);
    if (table === undefined) return null;
    const items = rank(columnsOf(table), typed).slice(0, MAX_COMPLETIONS);
    return items.length === 0 ? null : { start: caret - typed.length, end: caret, items };
  }
  if (word === "") return null;

  const start = caret - word.length;
  const prefix = before.slice(0, start);
  let items: SqlCompletionItem[];
  if (TABLE_CONTEXT.test(prefix)) {
    items = rank(tableItems(tables), word);
  } else {
    const referenced = [...new Set(referencedTables(sql, tables).values())];
    const lowercase = word === word.toLowerCase();
    const keywords = KEYWORDS.map((keyword): SqlCompletionItem => ({
      label: lowercase ? keyword : keyword.toUpperCase(),
      kind: "keyword",
      detail: "",
    }));
    items = [
      ...rank(referenced.flatMap(columnsOf), word),
      ...rank(keywords, word),
      ...rank(tableItems(tables), word),
    ];
  }
  const seen = new Set<string>();
  const unique = items.filter((item) => {
    const key = `${item.kind}:${item.label}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return unique.length === 0
    ? null
    : { start, end: caret, items: unique.slice(0, MAX_COMPLETIONS) };
};

/** The SQL with the completion applied, and where the caret goes. */
export const applySqlCompletion = (sql: string, completion: SqlCompletion, label: string) => ({
  sql: sql.slice(0, completion.start) + label + sql.slice(completion.end),
  caret: completion.start + label.length,
});
