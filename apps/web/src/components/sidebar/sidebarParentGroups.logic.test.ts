import { describe, expect, it } from "vite-plus/test";

import { groupFoldersByParent, workspaceParentFolder } from "./sidebarParentGroups.logic";

describe("workspaceParentFolder", () => {
  it("names the folder that holds the project", () => {
    expect(workspaceParentFolder("/home/dev/clients/acme/api")).toEqual({
      key: "/home/dev/clients/acme",
      label: "acme",
    });
    expect(workspaceParentFolder("/home/dev/clients/acme/api/")).toEqual({
      key: "/home/dev/clients/acme",
      label: "acme",
    });
    expect(workspaceParentFolder("C:\\work\\acme\\api")).toEqual({
      key: "C:\\work\\acme",
      label: "acme",
    });
  });

  it("has no parent for roots and empty paths", () => {
    expect(workspaceParentFolder(null)).toBeNull();
    expect(workspaceParentFolder("/repo")).toBeNull();
    expect(workspaceParentFolder("C:\\repo")).toBeNull();
  });
});

describe("groupFoldersByParent", () => {
  const folder = (name: string, root: string, archived = false) => ({ name, root, archived });
  const group = (folders: ReturnType<typeof folder>[]) =>
    groupFoldersByParent(
      folders,
      (f) => f.root,
      (f) => f.archived,
    )?.map((g) => [g.parent?.label ?? null, g.folders.map((f) => f.name)]);

  it("returns null when every project shares one parent", () => {
    expect(group([folder("api", "/w/acme/api"), folder("web", "/w/acme/web")])).toBeUndefined();
  });

  it("orders runs by first appearance and keeps archived folders below", () => {
    expect(
      group([
        folder("api", "/w/acme/api"),
        folder("site", "/w/globex/site"),
        folder("old", "/w/acme/old", true),
        folder("web", "/w/acme/web"),
      ]),
    ).toEqual([
      ["acme", ["api", "web"]],
      ["globex", ["site"]],
      [null, ["old"]],
    ]);
  });

  it("runs a folder under its chosen section, joining the parent folder of that name", () => {
    const sections: Record<string, string> = { shop: "Acme", pony: "Personal projects" };
    expect(
      groupFoldersByParent(
        [
          folder("api", "/w/acme/api"),
          folder("shop", "/w/agency/shop"),
          folder("pony", "/w/scratch/pony"),
        ],
        (f) => f.root,
        (f) => f.archived,
        (f) => sections[f.name] ?? null,
      )?.map((g) => [g.parent?.label ?? null, g.folders.map((f) => f.name)]),
    ).toEqual([
      ["acme", ["api", "shop"]],
      ["Personal projects", ["pony"]],
    ]);
  });
});
