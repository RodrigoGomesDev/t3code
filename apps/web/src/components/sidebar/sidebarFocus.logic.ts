import type { EnvironmentId, ProjectId } from "@t3tools/contracts";

import { workspaceParentFolder } from "./sidebarParentGroups.logic";

/**
 * Focus mode narrows the sidebar to the open thread's company: every project kept in the
 * same parent folder on disk (`~/clients/acme/api` and `~/clients/acme/web`). When that
 * folder holds every project, it says nothing about a company, so focus keeps only the
 * open project. Pressing focus again on the same scope lists every project again.
 */

export interface FocusableProjectGroup {
  readonly projectKey: string;
  readonly workspaceRoot: string | null;
  readonly archived: boolean;
  readonly memberProjectRefs: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly projectId: ProjectId;
  }>;
}

export function resolveSidebarFocusScope(input: {
  readonly groups: ReadonlyArray<FocusableProjectGroup>;
  readonly currentKeys: ReadonlyArray<string>;
  readonly project: { readonly environmentId: EnvironmentId; readonly projectId: ProjectId } | null;
}): string[] {
  const active =
    input.project === null
      ? undefined
      : input.groups.find((group) =>
          group.memberProjectRefs.some(
            (ref) =>
              ref.environmentId === input.project!.environmentId &&
              ref.projectId === input.project!.projectId,
          ),
        );
  if (active === undefined) return [];
  const listed = input.groups.filter((group) => !group.archived);
  const parent = workspaceParentFolder(active.workspaceRoot);
  const siblings =
    parent === null
      ? []
      : listed.filter((group) => workspaceParentFolder(group.workspaceRoot)?.key === parent.key);
  const keys =
    siblings.length > 1 && siblings.length < listed.length
      ? siblings.map((group) => group.projectKey)
      : [active.projectKey];
  const sameScope =
    keys.length === input.currentKeys.length &&
    keys.every((key) => input.currentKeys.includes(key));
  return sameScope ? [] : keys;
}

const FOCUS_EVENT = "kov:sidebar-focus-project";

/** Asks the mounted sidebar to toggle focus on the open thread's company. */
export function requestSidebarFocus(): void {
  window.dispatchEvent(new Event(FOCUS_EVENT));
}

export function onSidebarFocusRequest(listener: () => void): () => void {
  window.addEventListener(FOCUS_EVENT, listener);
  return () => window.removeEventListener(FOCUS_EVENT, listener);
}
