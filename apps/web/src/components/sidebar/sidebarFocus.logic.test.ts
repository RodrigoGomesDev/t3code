import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { resolveSidebarFocusScope } from "./sidebarFocus.logic";

const env = "env-1" as EnvironmentId;
const group = (key: string, root: string, archived = false) => ({
  projectKey: key,
  workspaceRoot: root,
  archived,
  memberProjectRefs: [{ environmentId: env, projectId: key as ProjectId }],
});
const groups = [
  group("api", "/home/me/clients/acme/api"),
  group("web", "/home/me/clients/acme/web"),
  group("site", "/home/me/clients/other/site"),
  group("old", "/home/me/clients/acme/old", true),
];
const at = (projectId: string) => ({ environmentId: env, projectId: projectId as ProjectId });

describe("resolveSidebarFocusScope", () => {
  it("focuses every listed project in the open project's parent folder", () => {
    expect(resolveSidebarFocusScope({ groups, currentKeys: [], project: at("web") })).toEqual([
      "api",
      "web",
    ]);
  });

  it("keeps only the open project when it is alone in its folder", () => {
    expect(resolveSidebarFocusScope({ groups, currentKeys: [], project: at("site") })).toEqual([
      "site",
    ]);
  });

  it("keeps only the open project when its folder holds every project", () => {
    const flat = [group("a", "/code/a"), group("b", "/code/b")];
    expect(resolveSidebarFocusScope({ groups: flat, currentKeys: [], project: at("a") })).toEqual([
      "a",
    ]);
  });

  it("lists every project again when the focus is already on", () => {
    expect(
      resolveSidebarFocusScope({ groups, currentKeys: ["web", "api"], project: at("api") }),
    ).toEqual([]);
  });

  it("lists every project when no project is open", () => {
    expect(resolveSidebarFocusScope({ groups, currentKeys: ["site"], project: null })).toEqual([]);
  });
});
