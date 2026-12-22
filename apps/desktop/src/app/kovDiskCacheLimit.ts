// Kov: Chromium sizes its HTTP cache from free disk space, which let it pass 700 MB. With a
// ceiling it evicts the oldest entries by itself, at start and as it writes.

/** The most the HTTP cache of every Kov window and preview may take on disk. */
export const KOV_DISK_CACHE_BYTES = 256 * 1024 * 1024;

export interface KovDiskCacheCommandLine {
  readonly hasSwitch: (switchName: string) => boolean;
  readonly appendSwitch: (switchName: string, value: string) => void;
}

/** Caps the cache before the app is ready; a `--disk-cache-size` given at launch wins. */
export function applyKovDiskCacheLimit(commandLine: KovDiskCacheCommandLine): void {
  if (commandLine.hasSwitch("disk-cache-size")) return;
  commandLine.appendSwitch("disk-cache-size", String(KOV_DISK_CACHE_BYTES));
}
