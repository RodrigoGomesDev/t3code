import { describe, expect, it } from "vite-plus/test";

import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";

import {
  extractToken,
  findLoginEndpoint,
  HISTORY_LIMIT,
  initialBaseUrl,
  rankApiUrls,
  repoLabel,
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

describe("api login", () => {
  it("finds the login route and skips refresh or sign-up routes", () => {
    const endpoints = [
      { method: "POST", path: "/auth/refresh" },
      { method: "POST", path: "/auth/register" },
      { method: "GET", path: "/auth/login" },
      { method: "POST", path: "/v1/auth/login" },
    ];
    expect(findLoginEndpoint(endpoints)?.path).toBe("/v1/auth/login");
    expect(findLoginEndpoint([{ method: "POST", path: "/oauth/token" }])?.path).toBe(
      "/oauth/token",
    );
    expect(findLoginEndpoint([{ method: "POST", path: "/users" }])).toBeUndefined();
  });

  it("extracts the token from common response shapes", () => {
    expect(extractToken('{"accessToken":"a"}')).toBe("a");
    expect(extractToken('{"data":{"access_token":"b"}}')).toBe("b");
    expect(extractToken("aaa.bbb.ccc")).toBe("aaa.bbb.ccc");
    expect(extractToken('{"user":{"id":1}}')).toBeNull();
    expect(extractToken("<html>")).toBeNull();
  });

  it("opens with the stored URL, the dev server or the only suggestion", () => {
    const base = { envName: "staging", localUrl: "http://localhost:3000", suggestions: [] };
    expect(initialBaseUrl({ ...base, stored: "https://typed" })).toBe("https://typed");
    expect(initialBaseUrl({ ...base, stored: null, envName: "local" })).toBe(
      "http://localhost:3000",
    );
    expect(initialBaseUrl({ ...base, stored: null, suggestions: ["https://a", "https://a"] })).toBe(
      "https://a",
    );
    expect(initialBaseUrl({ ...base, stored: null, suggestions: ["https://a", "https://b"] })).toBe(
      "",
    );
  });
});

describe("rankApiUrls", () => {
  const urls = [
    { name: "SUBIDOMETRO_API_URL", url: "https://pro.test" },
    { name: "SUBIDOMETRO_LIGA_API_URL", url: "https://liga.test" },
    { name: "MASTER_API_URL", url: "https://master.test" },
  ];
  it("prefers the address whose variable names the repo", () => {
    expect(rankApiUrls("subidometro/api", urls).preferred).toBe("https://pro.test");
    expect(rankApiUrls("subidometro-liga-dos-subidos/api", urls).preferred).toBe(
      "https://liga.test",
    );
    expect(rankApiUrls("billing", urls)).toEqual({
      urls: ["https://pro.test", "https://liga.test", "https://master.test"],
      preferred: null,
    });
  });
  it("uses the preferred address when nothing was typed", () => {
    expect(
      initialBaseUrl({
        stored: null,
        envName: "homolog",
        localUrl: null,
        suggestions: ["https://a", "https://b"],
        preferred: "https://b",
      }),
    ).toBe("https://b");
  });
});

describe("repoLabel", () => {
  const labels = { shop: "Store", "shop/apps/admin": "Admin · Store", "api-core": "Backend" };
  it("finds a repo's or app's friendly name", () => {
    expect(repoLabel(labels, "api-core")).toBe("Backend");
    expect(repoLabel(labels, "shop/admin")).toBe("Admin · Store");
    expect(repoLabel(labels, "shop/api")).toBe("Store · api");
    expect(repoLabel(labels, "other")).toBeNull();
    expect(repoLabel(undefined, "api-core")).toBeNull();
  });
});
