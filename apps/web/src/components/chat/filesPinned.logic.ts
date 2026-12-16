const FILES_PINNED_PREFIX = "kov:files-pinned:";

/** Whether a project keeps its file explorer open beside the chat, per viewer. */
export const filesPinnedKey = (environmentId: string, projectId: string) =>
  `${FILES_PINNED_PREFIX}${environmentId}:${projectId}`;

/** Blocked storage reads as "not pinned": the explorer then stays a click away. */
export const readFilesPinned = (key: string): boolean => {
  try {
    return globalThis.localStorage?.getItem(key) === "1";
  } catch {
    return false;
  }
};

export const writeFilesPinned = (key: string, pinned: boolean) => {
  try {
    if (pinned) globalThis.localStorage?.setItem(key, "1");
    else globalThis.localStorage?.removeItem(key);
  } catch {
    // Storage can be blocked; the explorer then just does not reopen by itself.
  }
};
