import type {
  WorkspaceDatabase,
  WorkspaceDiscovery,
  WorkspaceEnvironment,
  WorkspaceRepo,
} from "@t3tools/contracts";

export interface EnvironmentSummary {
  readonly name: string;
  readonly readOnly: boolean;
  readonly databaseCount: number;
  readonly apiUrlCount: number;
}

/** One line per environment: what it connects to, so the user can pick the right one. */
export const summarizeEnvironments = (
  environments: ReadonlyArray<WorkspaceEnvironment>,
): ReadonlyArray<EnvironmentSummary> =>
  environments.map((environment) => ({
    name: environment.name,
    readOnly: environment.readOnly,
    databaseCount: environment.databases.length,
    apiUrlCount: environment.apiUrls?.length ?? 0,
  }));

/** An API the page can open: it serves HTTP and publishes OpenAPI docs. */
export const hasApiDocs = (repo: WorkspaceRepo) =>
  repo.localUrl !== null && repo.openApiPath !== null;

/** APIs with docs first, then other servers, then the rest; by name inside each group. */
export const sortReposForOverview = (
  repos: ReadonlyArray<WorkspaceRepo>,
): ReadonlyArray<WorkspaceRepo> => {
  const rank = (repo: WorkspaceRepo) => (hasApiDocs(repo) ? 0 : repo.localUrl !== null ? 1 : 2);
  return repos.toSorted(
    (left, right) => rank(left) - rank(right) || left.name.localeCompare(right.name),
  );
};

export interface OverviewShortcuts {
  readonly firstApi: WorkspaceRepo | null;
  readonly firstDatabase: WorkspaceDatabase | null;
}

/** Targets for the quick actions: the first API with docs and the environment's first database. */
export const overviewShortcuts = (
  discovery: Pick<WorkspaceDiscovery, "repos">,
  environment: Pick<WorkspaceEnvironment, "databases"> | null,
): OverviewShortcuts => ({
  firstApi: discovery.repos.find(hasApiDocs) ?? null,
  firstDatabase: environment?.databases[0] ?? null,
});
