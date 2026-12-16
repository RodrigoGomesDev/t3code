import type { WorkspaceEnvironment } from "@t3tools/contracts";

/** The choice that shows the connections typed in by hand instead of the project's databases. */
export const MANUAL_CHOICE = "manual";

const environmentRank = (name: string) => {
  const lower = name.toLowerCase();
  if (/^(dev|development|desenvolvimento)$/.test(lower)) return 0;
  if (/^(hml|homolog|homologation|staging|stage|qa)$/.test(lower)) return 1;
  if (/^(prod|production|producao)$/.test(lower)) return 2;
  if (lower === "local") return 4;
  return 3;
};

/**
 * Environments that have databases, the way a team walks them: development, homolog,
 * production, anything else, and the plain local `.env` last.
 */
export const environmentsWithDatabases = (
  environments: ReadonlyArray<WorkspaceEnvironment>,
): ReadonlyArray<WorkspaceEnvironment> =>
  environments
    .filter((environment) => environment.databases.length > 0)
    .toSorted((a, b) => environmentRank(a.name) - environmentRank(b.name));

/** One select value per database of an environment; database ids may contain colons. */
export const databaseChoice = (environment: string, databaseId: string) =>
  `${environment}|${databaseId}`;

export const parseDatabaseChoice = (choice: string) => {
  const separator = choice.indexOf("|");
  if (separator <= 0) return null;
  return { environment: choice.slice(0, separator), databaseId: choice.slice(separator + 1) };
};

/** The remembered choice when it still names something that exists, otherwise nothing. */
export const validChoice = (
  choice: string | null,
  environments: ReadonlyArray<WorkspaceEnvironment>,
) => {
  if (choice === MANUAL_CHOICE) return choice;
  const parsed = choice === null ? null : parseDatabaseChoice(choice);
  if (parsed === null) return null;
  const environment = environments.find((item) => item.name === parsed.environment);
  return environment?.databases.some((database) => database.id === parsed.databaseId)
    ? choice
    : null;
};

const storageKey = (environmentId: string, projectId: string) =>
  `kov:db-panel:${environmentId}:${projectId}`;

export const readDatabaseChoice = (environmentId: string, projectId: string) => {
  try {
    return globalThis.localStorage?.getItem(storageKey(environmentId, projectId)) ?? null;
  } catch {
    return null;
  }
};

export const writeDatabaseChoice = (environmentId: string, projectId: string, choice: string) => {
  try {
    globalThis.localStorage?.setItem(storageKey(environmentId, projectId), choice);
  } catch {
    // Storage can be full or blocked; the panel then just forgets the choice.
  }
};
