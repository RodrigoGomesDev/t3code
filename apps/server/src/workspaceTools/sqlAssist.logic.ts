import type { DatabaseTable } from "@t3tools/contracts";

/**
 * Builds the prompt that turns a request into SQL with as few tokens as possible: every table
 * name, but columns only for the handful of tables the request, the editor or the error point at.
 */

export const MAX_DETAILED_TABLES = 10;
const MAX_NAME_LIST_CHARS = 6_000;
const MAX_COLUMNS_CHARS = 8_000;
const MAX_SQL_CHARS = 4_000;
const MAX_REQUEST_CHARS = 1_000;

const SHORT_TYPES: Record<string, string> = {
  "character varying": "varchar",
  "timestamp with time zone": "timestamptz",
  "timestamp without time zone": "timestamp",
  "double precision": "float8",
  "USER-DEFINED": "enum",
  ARRAY: "array",
};

const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

const words = (text: string) => normalize(text).match(/[a-z0-9_]{3,}/g) ?? [];

const tableName = (table: DatabaseTable) =>
  table.schema === "public" ? table.name : `${table.schema}.${table.name}`;

/** Two words match when one starts with the other's first four letters: "usuarios" ~ "users" fails, "clans" ~ "clan" works. */
const related = (a: string, b: string) =>
  a.length >= 4 && b.length >= 4 && (a.startsWith(b.slice(0, 4)) || b.startsWith(a.slice(0, 4)));

/** The tables most likely needed, best first: named in the SQL or error, then by name, then by column. */
export const relevantTables = (
  tables: ReadonlyArray<DatabaseTable>,
  input: { readonly request: string; readonly sql: string; readonly error?: string | undefined },
): ReadonlyArray<DatabaseTable> => {
  const named = new Set(words(`${input.sql} ${input.error ?? ""}`));
  const asked = words(input.request);
  const scores = new Map<DatabaseTable, number>();
  for (const table of tables) {
    const name = normalize(table.name);
    let score = named.has(name) ? 100 : 0;
    const parts = name.split("_");
    for (const word of asked) {
      if (word === name) score += 20;
      else if (parts.some((part) => related(part, word))) score += 8;
    }
    for (const column of table.columns) {
      const columnName = normalize(column.name);
      if (asked.some((word) => word === columnName)) score += 2;
    }
    if (score > 0) scores.set(table, score);
  }
  // A join usually needs the tables a likely table points to. A copy, since this adds entries.
  const direct = Array.from(scores);
  for (const [table, score] of direct) {
    for (const fk of table.foreignKeys ?? []) {
      const target = tables.find((t) => t.schema === fk.refSchema && t.name === fk.refTable);
      if (target !== undefined && !scores.has(target)) scores.set(target, score / 10);
    }
  }
  return [...scores]
    .toSorted((a, b) => b[1] - a[1])
    .slice(0, MAX_DETAILED_TABLES)
    .map(([table]) => table);
};

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

const describeTable = (table: DatabaseTable) => {
  const columns = table.columns
    .map((column) => `${column.name} ${SHORT_TYPES[column.type] ?? column.type}`)
    .join(", ");
  const keys = (table.foreignKeys ?? [])
    .map((fk) => `${fk.column}->${fk.refTable}.${fk.refColumn}`)
    .join(", ");
  return `${tableName(table)}(${columns})${keys === "" ? "" : ` fk ${keys}`}`;
};

export const buildSqlPrompt = (input: {
  readonly tables: ReadonlyArray<DatabaseTable>;
  readonly request: string;
  readonly sql: string;
  readonly error?: string | undefined;
  readonly readOnly: boolean;
  /** Tables to describe in full; by default the ones `relevantTables` picks. */
  readonly detailed?: ReadonlyArray<DatabaseTable> | undefined;
}) => {
  const detailed = input.detailed ?? relevantTables(input.tables, input);
  const lines = [
    "Write one PostgreSQL query for the request below. Put only the SQL in the reply: no explanation, no Markdown.",
    "Use only the tables and columns listed. Text values go in single quotes. Add LIMIT 100 when listing rows.",
    input.readOnly
      ? "The database is read-only: write a SELECT."
      : "Prefer SELECT; write data only when the request asks for it.",
    `Tables: ${clip(input.tables.map(tableName).join(", "), MAX_NAME_LIST_CHARS)}`,
  ];
  if (detailed.length > 0) {
    lines.push(
      `Columns of the likely tables:\n${clip(detailed.map(describeTable).join("\n"), MAX_COLUMNS_CHARS)}`,
    );
  }
  const sql = input.sql.trim();
  if (sql !== "") lines.push(`Current SQL:\n${clip(sql, MAX_SQL_CHARS)}`);
  if (input.error !== undefined && input.error.trim() !== "") {
    lines.push(`It failed with: ${clip(input.error.trim(), MAX_REQUEST_CHARS)}`);
  }
  lines.push(`Request: ${clip(input.request.trim(), MAX_REQUEST_CHARS)}`);
  return lines.join("\n\n");
};

/** The model's reply without fences or a leading "sql" label. */
export const cleanSqlReply = (reply: string) => {
  const fenced = /```(?:sql|postgresql)?\s*([\s\S]*?)```/i.exec(reply);
  return (fenced?.[1] ?? reply).trim();
};

/**
 * When nothing in the request names a table (say it is in another language than the schema), a
 * first, short call picks the tables from their names alone.
 */
export const buildTablePickPrompt = (tables: ReadonlyArray<DatabaseTable>, request: string) =>
  [
    `Which tables of this PostgreSQL database does the request below need? Reply with at most ${MAX_DETAILED_TABLES} table names from the list, comma separated, nothing else.`,
    `Tables: ${clip(tables.map(tableName).join(", "), MAX_NAME_LIST_CHARS)}`,
    `Request: ${clip(request.trim(), MAX_REQUEST_CHARS)}`,
  ].join("\n\n");

export const parseTablePick = (reply: string, tables: ReadonlyArray<DatabaseTable>) => {
  const byName = new Map(tables.map((table) => [normalize(tableName(table)), table]));
  const picked = new Set<DatabaseTable>();
  for (const raw of reply.split(/[\s,;`"']+/)) {
    const table = byName.get(normalize(raw.replace(/^public\./, "")));
    if (table !== undefined) picked.add(table);
  }
  return [...picked].slice(0, MAX_DETAILED_TABLES);
};
