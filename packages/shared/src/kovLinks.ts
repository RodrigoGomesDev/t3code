// Kov's own addresses. Kov is independent of T3 Code, so nothing here points at T3's sites.

export const KOV_REPOSITORY = "RodrigoGomesDev/kov";
export const KOV_REPOSITORY_URL = `https://github.com/${KOV_REPOSITORY}`;

/** A page of the documentation kept in the repository, such as `user/custom-frontends.md`. */
export function kovDocsUrl(path: string): string {
  return `${KOV_REPOSITORY_URL}/blob/main/docs/${path}`;
}

/** The MIT license, whose warranty and liability terms cover the app. */
export const KOV_LICENSE_URL = `${KOV_REPOSITORY_URL}/blob/main/LICENSE`;
