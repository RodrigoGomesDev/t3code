/**
 * Sections of the file tree: a project's `.kov/labels.json` may put its top-level folders under
 * named groups, each shown as one collapsible node above them. The tree then holds
 * `<group>/<folder>/...` while everything else in the panel keeps real paths, so the panel turns
 * a path into the tree's form on the way in and back on the way out.
 */
export interface FileTreeGroups {
  /** Group of each top-level folder that has one. */
  readonly byFolder: ReadonlyMap<string, string>;
  /** Tree paths of the group nodes, with the trailing slash the tree uses for folders. */
  readonly groupPaths: ReadonlyArray<string>;
}

export const NO_FILE_TREE_GROUPS: FileTreeGroups = { byFolder: new Map(), groupPaths: [] };

/**
 * Groups for these top-level entries. A group named like a real top-level entry is skipped so a
 * tree path never means two things, and a group keeps only folders that exist.
 */
export const fileTreeGroups = (
  groups: ReadonlyArray<{ readonly name: string; readonly folders: ReadonlyArray<string> }>,
  topLevelNames: ReadonlySet<string>,
): FileTreeGroups => {
  const byFolder = new Map<string, string>();
  const groupPaths: string[] = [];
  for (const group of groups) {
    const name = group.name.trim();
    if (name === "" || name.includes("/") || topLevelNames.has(name)) continue;
    const folders = group.folders.filter(
      (folder) => topLevelNames.has(folder) && !byFolder.has(folder),
    );
    if (folders.length === 0) continue;
    for (const folder of folders) byFolder.set(folder, name);
    groupPaths.push(`${name}/`);
  }
  return byFolder.size === 0 ? NO_FILE_TREE_GROUPS : { byFolder, groupPaths };
};

const topSegment = (path: string) => {
  const slash = path.indexOf("/");
  return slash < 0 ? path : path.slice(0, slash);
};

/** A real path (folders may end in `/`) as the tree holds it. */
export const toTreePath = (groups: FileTreeGroups, path: string) => {
  const group = groups.byFolder.get(topSegment(path));
  return group === undefined ? path : `${group}/${path}`;
};

/** A tree path back as the real path; a group node itself becomes "". */
export const fromTreePath = (groups: FileTreeGroups, treePath: string) => {
  if (groups.groupPaths.length === 0) return treePath;
  const slash = treePath.indexOf("/");
  if (slash < 0) return treePath;
  const head = treePath.slice(0, slash);
  if (!groups.groupPaths.includes(`${head}/`)) return treePath;
  return treePath.slice(slash + 1);
};

export const isGroupTreePath = (groups: FileTreeGroups, treePath: string) =>
  groups.groupPaths.includes(treePath.endsWith("/") ? treePath : `${treePath}/`);
