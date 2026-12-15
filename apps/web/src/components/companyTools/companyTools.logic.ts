const TOKEN_PREFIX = "rgcode:api-token:";

/** Tokens are a per-viewer convenience; the page works the same when storage is unavailable. */
export const readStoredToken = (key: string) => {
  try {
    return globalThis.localStorage?.getItem(`${TOKEN_PREFIX}${key}`) ?? "";
  } catch {
    return "";
  }
};

export const writeStoredToken = (key: string, value: string) => {
  try {
    if (value.trim() === "") globalThis.localStorage?.removeItem(`${TOKEN_PREFIX}${key}`);
    else globalThis.localStorage?.setItem(`${TOKEN_PREFIX}${key}`, value);
  } catch {
    // Storage can be blocked; the token then lasts for this view only.
  }
};
