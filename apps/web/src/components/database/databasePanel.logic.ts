import type { DatabaseConnection, DatabaseConnectionList, DatabaseTable } from "@t3tools/contracts";

let connectionSequence = 0;

/** Unique within a project's list, which is all an id needs to be. */
export const newConnectionId = (now: number) => {
  connectionSequence += 1;
  return `${now.toString(36)}-${connectionSequence.toString(36)}`;
};

export const upsertConnection = (
  list: DatabaseConnectionList,
  connection: DatabaseConnection,
): DatabaseConnectionList => {
  const exists = list.connections.some((item) => item.id === connection.id);
  return {
    connections: exists
      ? list.connections.map((item) => (item.id === connection.id ? connection : item))
      : [...list.connections, connection],
  };
};

const quoteIdentifier = (name: string) => `"${name.replaceAll('"', '""')}"`;

export const previewQuery = (table: DatabaseTable) =>
  `select * from ${quoteIdentifier(table.schema)}.${quoteIdentifier(table.name)} limit 100;`;

/** Columns the database usually fills by itself; a template leaves them out. */
const GENERATED_COLUMN = /^(id|created_at|updated_at|createdat|updatedat)$/i;

const placeholderFor = (type: string) => {
  const t = type.toLowerCase();
  if (/bool/.test(t)) return "false";
  if (/int|numeric|decimal|real|double|float|money|serial/.test(t)) return "0";
  if (/timestamp/.test(t)) return "now()";
  if (/^date/.test(t)) return "current_date";
  if (/uuid/.test(t)) return "gen_random_uuid()";
  if (/json/.test(t)) return "'{}'";
  if (/\[\]|^array/.test(t)) return "'{}'";
  return "'example'";
};

/**
 * An INSERT to fill in for test data: one placeholder per column, generated ids and timestamps
 * left to the database, foreign keys marked so the value can be looked up first.
 */
export const insertTemplate = (table: DatabaseTable) => {
  const references = new Map(
    (table.foreignKeys ?? []).map((key) => [
      key.column,
      `${key.refSchema}.${key.refTable}(${key.refColumn})`,
    ]),
  );
  const columns = table.columns.filter(
    (column) => !GENERATED_COLUMN.test(column.name) || references.has(column.name),
  );
  const target = `${quoteIdentifier(table.schema)}.${quoteIdentifier(table.name)}`;
  if (columns.length === 0) return `insert into ${target} default values returning *;`;
  const width = Math.max(...columns.map((column) => quoteIdentifier(column.name).length));
  const lines = columns.map((column, index) => {
    const comma = index === columns.length - 1 ? "" : ",";
    const ref = references.get(column.name);
    const note = `-- ${quoteIdentifier(column.name).padEnd(width)} ${column.type}${ref === undefined ? "" : ` → ${ref}`}`;
    return `  ${placeholderFor(column.type)}${comma} ${note}`;
  });
  return [
    `insert into ${target} (${columns.map((column) => quoteIdentifier(column.name)).join(", ")})`,
    "values (",
    ...lines,
    ")",
    "returning *;",
  ].join("\n");
};
