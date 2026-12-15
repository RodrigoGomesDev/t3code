import type { WorkspaceSavedQuery, WorkspaceSavedQueryList } from "@t3tools/contracts";

const TOKEN_PREFIX = "rgcode:api-token:";

/** Tokens are a per-viewer convenience; the page works the same when storage is unavailable. */
export const readStoredToken = (key: string) => {
  try {
    return globalThis.localStorage?.getItem(`${TOKEN_PREFIX}${key}`) ?? "";
  } catch {
    return "";
  }
};

export const writeStoredToken = (key: string, value: string) => {
  try {
    if (value.trim() === "") globalThis.localStorage?.removeItem(`${TOKEN_PREFIX}${key}`);
    else globalThis.localStorage?.setItem(`${TOKEN_PREFIX}${key}`, value);
  } catch {
    // Storage can be blocked; the token then lasts for this view only.
  }
};

const HISTORY_PREFIX = "kov:sql-history:";
export const HISTORY_LIMIT = 30;

/** Newest first; running a query again moves it to the top instead of repeating it. */
export const pushHistory = (history: ReadonlyArray<string>, sql: string) => {
  const text = sql.trim();
  if (text === "") return history;
  return [text, ...history.filter((item) => item !== text)].slice(0, HISTORY_LIMIT);
};

/** History is per viewer, like tokens; a blocked or corrupt store reads as empty. */
export const readHistory = (key: string): ReadonlyArray<string> => {
  try {
    const parsed: unknown = JSON.parse(
      globalThis.localStorage?.getItem(`${HISTORY_PREFIX}${key}`) ?? "[]",
    );
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string").slice(0, HISTORY_LIMIT)
      : [];
  } catch {
    return [];
  }
};

export const writeHistory = (key: string, history: ReadonlyArray<string>) => {
  try {
    globalThis.localStorage?.setItem(`${HISTORY_PREFIX}${key}`, JSON.stringify(history));
  } catch {
    // Storage can be blocked; the history then lasts for this view only.
  }
};

let savedQuerySequence = 0;

/** Unique within a project's list, which is all an id needs to be. */
export const newSavedQueryId = (now: number) => {
  savedQuerySequence += 1;
  return `${now.toString(36)}-${savedQuerySequence.toString(36)}`;
};

/** Saving under a name that already exists replaces that query's SQL. */
export const saveQuery = (
  list: WorkspaceSavedQueryList,
  query: WorkspaceSavedQuery,
): WorkspaceSavedQueryList => {
  const existing = list.queries.find((item) => item.name === query.name);
  return existing === undefined
    ? { queries: [...list.queries, query] }
    : {
        queries: list.queries.map((item) =>
          item.id === existing.id ? { ...item, sql: query.sql } : item,
        ),
      };
};

/** First line of the SQL, for a one-line list entry. */
export const sqlPreview = (sql: string) => sql.trim().split(/\r?\n/)[0] ?? "";
