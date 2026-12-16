import { describe, expect, it } from "vite-plus/test";

import type { WorkspaceEnvironment, WorkspaceRepo } from "@t3tools/contracts";

import {
  hasApiDocs,
  overviewShortcuts,
  sortReposForOverview,
  summarizeEnvironments,
} from "./companyOverview.logic";

const repo = (
  name: string,
  localUrl: string | null,
  openApiPath: string | null,
): WorkspaceRepo => ({
  name,
  kind: "node",
  localUrl,
  openApiPath,
});

const database = (id: string) => ({ id, repo: id, label: id, source: "env-url" as const });

describe("company overview", () => {
  it("counts databases and API addresses per environment", () => {
    const environments: ReadonlyArray<WorkspaceEnvironment> = [
      { name: "local", readOnly: false, databases: [database("a")] },
      {
        name: "production",
        readOnly: true,
        databases: [database("a"), database("b")],
        apiUrls: [{ repo: "web", name: "API_URL", url: "https://example.test" }],
      },
    ];
    expect(summarizeEnvironments(environments)).toEqual([
      { name: "local", readOnly: false, databaseCount: 1, apiUrlCount: 0 },
      { name: "production", readOnly: true, databaseCount: 2, apiUrlCount: 1 },
    ]);
  });

  it("lists APIs with docs first, then servers, then the rest", () => {
    const repos = [
      repo("zeta-lib", null, null),
      repo("web", "http://localhost:3000", null),
      repo("orders", "http://localhost:4000", "/docs-json"),
      repo("billing", "http://localhost:4001", "/docs-json"),
    ];
    expect(sortReposForOverview(repos).map((item) => item.name)).toEqual([
      "billing",
      "orders",
      "web",
      "zeta-lib",
    ]);
    expect(hasApiDocs(repos[1]!)).toBe(false);
  });

  it("picks the first API with docs and the environment's first database", () => {
    const repos = [repo("web", "http://localhost:3000", null), repo("api", "http://x", "/docs")];
    expect(overviewShortcuts({ repos }, { databases: [database("main")] })).toEqual({
      firstApi: repos[1],
      firstDatabase: database("main"),
    });
    expect(overviewShortcuts({ repos: [] }, null)).toEqual({
      firstApi: null,
      firstDatabase: null,
    });
  });
});
