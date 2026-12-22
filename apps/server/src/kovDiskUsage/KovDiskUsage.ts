// oxlint-disable effecttsgo/node-builtin-import -- lstat and readdir withFileTypes walk a folder without following links, which Effect's FileSystem does not offer
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

import type { KovDiskUsage, KovDiskUsagePart } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as ServerConfig from "../config.ts";

/** Bytes a file or folder takes, links not followed; anything unreadable counts as nothing. */
export async function measurePath(path: string): Promise<number> {
  let stat;
  try {
    stat = await NodeFSP.lstat(path);
  } catch {
    return 0;
  }
  if (!stat.isDirectory()) return stat.isFile() ? stat.size : 0;
  let entries;
  try {
    entries = await NodeFSP.readdir(path, { withFileTypes: true });
  } catch {
    return 0;
  }
  let total = 0;
  for (const entry of entries) total += await measurePath(NodePath.join(path, entry.name));
  return total;
}

/** The parts Settings > Storage lists, each one or more paths under the data folder. */
export function kovDiskUsageParts(config: {
  readonly baseDir: string;
  readonly stateDir: string;
  readonly dbPath: string;
  readonly attachmentsDir: string;
  readonly logsDir: string;
  readonly browserArtifactsDir: string;
}): ReadonlyArray<{ readonly part: KovDiskUsagePart; readonly paths: ReadonlyArray<string> }> {
  return [
    // SQLite keeps recent writes beside the file until a checkpoint.
    {
      part: "database",
      paths: [config.dbPath, `${config.dbPath}-wal`, `${config.dbPath}-shm`],
    },
    { part: "attachments", paths: [config.attachmentsDir] },
    { part: "dictation", paths: [NodePath.join(config.stateDir, "speech")] },
    { part: "logs", paths: [config.logsDir] },
    { part: "browser-artifacts", paths: [config.browserArtifactsDir] },
    { part: "scratch", paths: [NodePath.join(config.baseDir, "scratch")] },
    { part: "caches", paths: [NodePath.join(config.baseDir, "caches")] },
  ];
}

export class KovDiskUsageService extends Context.Service<
  KovDiskUsageService,
  { readonly read: Effect.Effect<KovDiskUsage> }
>()("t3/kovDiskUsage/KovDiskUsage/KovDiskUsageService") {}

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const parts = kovDiskUsageParts(config);
  const read = Effect.gen(function* () {
    const entries = yield* Effect.forEach(
      parts,
      ({ part, paths }) =>
        Effect.promise(async () => {
          let bytes = 0;
          for (const path of paths) bytes += await measurePath(path);
          return { part, path: paths[0] ?? config.baseDir, bytes };
        }),
      { concurrency: 4 },
    );
    const now = yield* DateTime.now;
    return { baseDir: config.baseDir, entries, measuredAt: DateTime.formatIso(now) };
  }).pipe(Effect.withSpan("KovDiskUsageService.read"));
  return KovDiskUsageService.of({ read });
});

export const layer = Layer.effect(KovDiskUsageService, make);
