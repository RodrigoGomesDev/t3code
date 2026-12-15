import { describe, expect, it } from "vite-plus/test";

import { HISTORY_LIMIT, pushHistory, saveQuery, sqlPreview } from "./companyTools.logic";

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
