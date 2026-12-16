/**
 * Groups the boring sidebar's project folders by the folder that holds each project
 * (`~/clients/acme/api` and `~/clients/acme/web` share `acme`). Nothing here knows a
 * company by name: the parent folder on disk is the only signal.
 */

export interface SidebarParentFolder {
  /** The parent folder's full path, used as a stable key. */
  readonly key: string;
  /** The parent folder's own name, shown as the header. */
  readonly label: string;
}

export interface SidebarParentGroup<F> {
  /** Null for folders kept below every group (archived projects, unknown roots). */
  readonly parent: SidebarParentFolder | null;
  readonly folders: readonly F[];
}

const trimTrailingSeparators = (path: string) => path.replace(/[\\/]+$/, "");

export function workspaceParentFolder(workspaceRoot: string | null): SidebarParentFolder | null {
  if (!workspaceRoot) return null;
  const root = trimTrailingSeparators(workspaceRoot.trim());
  const cut = Math.max(root.lastIndexOf("/"), root.lastIndexOf("\\"));
  if (cut <= 0) return null;
  const key = root.slice(0, cut);
  const labelCut = Math.max(key.lastIndexOf("/"), key.lastIndexOf("\\"));
  const label = key.slice(labelCut + 1);
  if (!label || label.endsWith(":")) return null;
  return { key, label };
}

/**
 * Orders folders into one run per parent folder, in the order each parent first appears,
 * keeping the folders' own order inside a run. Returns null when every folder shares one
 * parent (or none), because a single header would only add noise.
 */
export function groupFoldersByParent<F>(
  folders: readonly F[],
  workspaceRootOf: (folder: F) => string | null,
  keepBelow: (folder: F) => boolean,
): ReadonlyArray<SidebarParentGroup<F>> | null {
  const groups = new Map<string, { parent: SidebarParentFolder; folders: F[] }>();
  const below: F[] = [];
  for (const folder of folders) {
    const parent = keepBelow(folder) ? null : workspaceParentFolder(workspaceRootOf(folder));
    if (parent === null) {
      below.push(folder);
      continue;
    }
    const group = groups.get(parent.key);
    if (group) group.folders.push(folder);
    else groups.set(parent.key, { parent, folders: [folder] });
  }
  if (groups.size < 2) return null;
  const result: SidebarParentGroup<F>[] = [...groups.values()];
  if (below.length > 0) result.push({ parent: null, folders: below });
  return result;
}
