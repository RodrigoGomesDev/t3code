// Kov: how much each part of the server's data folder takes on disk, for Settings > Storage.
import * as Schema from "effect/Schema";

export const KovDiskUsagePart = Schema.Literals([
  "database",
  "attachments",
  "dictation",
  "logs",
  "browser-artifacts",
  "scratch",
  "caches",
]);
export type KovDiskUsagePart = typeof KovDiskUsagePart.Type;

export const KovDiskUsageEntry = Schema.Struct({
  part: KovDiskUsagePart,
  path: Schema.String,
  bytes: Schema.Number,
});
export type KovDiskUsageEntry = typeof KovDiskUsageEntry.Type;

export const KovDiskUsage = Schema.Struct({
  /** The data folder the parts live in, such as ~/.kov. */
  baseDir: Schema.String,
  entries: Schema.Array(KovDiskUsageEntry),
  measuredAt: Schema.String,
});
export type KovDiskUsage = typeof KovDiskUsage.Type;
