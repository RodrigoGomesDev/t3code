import { describe, expect, it } from "vite-plus/test";

import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";

import {
  HISTORY_LIMIT,
  lastToolsSearch,
  pickEnvironmentName,
  pushHistory,
  saveQuery,
  sqlPreview,
} from "./companyTools.logic";

describe("query history", () => {
  it("keeps the newest first, without repeats, up to the limit", () => {
    expect(pushHistory(["select 2", "select 1"], " select 1 ")).toEqual(["select 1", "select 2"]);
    expect(pushHistory(["select 1"], "   ")).toEqual(["select 1"]);
    const full = Array.from({ length: HISTORY_LIMIT }, (_, index) => `select ${index}`);
    const next = pushHistory(full, "select 'new'");
    expect(next).toHaveLength(HISTORY_LIMIT);
    expect(next[0]).toBe("select 'new'");
    expect(next).not.toContain(`select ${HISTORY_LIMIT - 1}`);
  });
});

describe("saved queries", () => {
  it("adds a new name and replaces the SQL of an existing one", () => {
    const first = saveQuery({ queries: [] }, { id: "a", name: "Users", sql: "select 1" });
    expect(first.queries).toEqual([{ id: "a", name: "Users", sql: "select 1" }]);
    const replaced = saveQuery(first, { id: "b", name: "Users", sql: "select 2" });
    expect(replaced.queries).toEqual([{ id: "a", name: "Users", sql: "select 2" }]);
    const added = saveQuery(replaced, { id: "c", name: "Orders", sql: "select 3" });
    expect(added.queries.map((query) => query.name)).toEqual(["Users", "Orders"]);
  });

  it("previews the first line", () => {
    expect(sqlPreview("\n  select *\nfrom t")).toBe("select *");
  });
});

describe("last opened project", () => {
  const project = (fields: { environmentId?: string; archivedAt?: string }) =>
    ({
      id: "p1",
      environmentId: "e1",
      archivedAt: null,
      ...fields,
    }) as unknown as EnvironmentProject;
  const remembered = { environmentId: "e1", projectId: "p1", envName: "staging" };

  it("opens the remembered project only while it is still listed and live", () => {
    expect(lastToolsSearch(remembered, [project({})])).toEqual({ env: "e1", project: "p1" });
    expect(lastToolsSearch(remembered, [project({ environmentId: "e2" })])).toEqual({});
    expect(lastToolsSearch(remembered, [project({ archivedAt: "2026-01-01T00:00:00Z" })])).toEqual(
      {},
    );
    expect(lastToolsSearch(null, [project({})])).toEqual({});
  });

  it("restores the remembered environment when the project still has it", () => {
    expect(pickEnvironmentName("staging", ["local", "staging"])).toBe("staging");
    expect(pickEnvironmentName("gone", ["local", "staging"])).toBe("local");
    expect(pickEnvironmentName(null, [])).toBeNull();
  });
});
