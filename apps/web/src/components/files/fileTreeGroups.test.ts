import { describe, expect, it } from "vite-plus/test";

import {
  fileTreeGroups,
  fromTreePath,
  isGroupTreePath,
  NO_FILE_TREE_GROUPS,
  toTreePath,
} from "./fileTreeGroups";

const top = new Set(["api", "web", "infra", "README.md", "SHOP"]);

describe("fileTreeGroups", () => {
  const groups = fileTreeGroups(
    [
      { name: "STORE", folders: ["api", "web", "missing"] },
      { name: "SHOP", folders: ["infra"] },
      { name: "OPS", folders: ["infra", "api"] },
    ],
    top,
  );

  it("keeps existing folders, skips names that clash with real entries, and never repeats a folder", () => {
    expect(groups.groupPaths).toEqual(["STORE/", "OPS/"]);
    expect([...groups.byFolder]).toEqual([
      ["api", "STORE"],
      ["web", "STORE"],
      ["infra", "OPS"],
    ]);
  });

  it("maps paths into the tree and back", () => {
    expect(toTreePath(groups, "api/src/main.ts")).toBe("STORE/api/src/main.ts");
    expect(toTreePath(groups, "web/")).toBe("STORE/web/");
    expect(toTreePath(groups, "README.md")).toBe("README.md");
    expect(fromTreePath(groups, "STORE/api/src/main.ts")).toBe("api/src/main.ts");
    expect(fromTreePath(groups, "STORE/")).toBe("");
    expect(fromTreePath(groups, "README.md")).toBe("README.md");
    expect(fromTreePath(groups, "SHOP/x")).toBe("SHOP/x");
    expect(isGroupTreePath(groups, "STORE/")).toBe(true);
    expect(isGroupTreePath(groups, "OPS")).toBe(true);
    expect(isGroupTreePath(groups, "STORE/api/")).toBe(false);
  });

  it("is a no-op without groups", () => {
    expect(fileTreeGroups([], top)).toBe(NO_FILE_TREE_GROUPS);
    expect(toTreePath(NO_FILE_TREE_GROUPS, "api/x")).toBe("api/x");
    expect(fromTreePath(NO_FILE_TREE_GROUPS, "api/x")).toBe("api/x");
  });
});
