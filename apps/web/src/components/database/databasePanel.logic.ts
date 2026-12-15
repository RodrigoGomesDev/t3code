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
