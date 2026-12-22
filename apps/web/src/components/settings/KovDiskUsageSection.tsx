// Kov: what each part of the data folder takes on disk, and the app cache with a way to clear it.
import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, KovDiskUsagePart } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { AsyncResult, Atom } from "effect/reactivity";
import { useGT } from "gt-react";
import { useState } from "react";

import { formatBytes } from "../../lib/formatBytes";
import { serverEnvironment } from "../../state/server";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { SettingsGroup } from "./SettingsGroup";
import { SettingsRow, SettingsSection } from "./settingsLayout";

interface Environment {
  readonly environmentId: EnvironmentId;
  readonly label: string;
}

function desktopCache() {
  const bridge = globalThis.window?.desktopBridge;
  return bridge?.getAppCacheSize && bridge.clearAppCache
    ? { size: bridge.getAppCacheSize, clear: bridge.clearAppCache }
    : null;
}

// Read when the page opens and again after a clear; older desktop hosts have no cache bridge.
const appCacheBytesAtom = Atom.make(
  Effect.promise(
    async () =>
      (await desktopCache()
        ?.size()
        .catch(() => null)) ?? null,
  ),
).pipe(Atom.withLabel("settings-kov-app-cache-bytes"));

export function KovDiskUsageSection(props: { readonly environments: ReadonlyArray<Environment> }) {
  const gt = useGT();
  const cache = desktopCache();
  return (
    <SettingsSection
      id="storage-disk-usage"
      title={gt`Disk usage`}
      description={gt`What Kov keeps on this computer. Conversations, settings and sign-ins are never cleared here.`}
    >
      {props.environments.map((environment) => (
        <EnvironmentDiskUsage
          key={environment.environmentId}
          environment={environment}
          showLabel={props.environments.length > 1}
        />
      ))}
      {cache ? <AppCacheRow clear={cache.clear} /> : null}
    </SettingsSection>
  );
}

function EnvironmentDiskUsage(props: {
  readonly environment: Environment;
  readonly showLabel: boolean;
}) {
  const gt = useGT();
  const atom = serverEnvironment.kovDiskUsage({
    environmentId: props.environment.environmentId,
    input: {},
  });
  const result = useAtomValue(atom);
  const measureAgain = useAtomRefresh(atom);
  // A machine on an older server has no such call: it shows nothing rather than an error.
  if (result._tag === "Failure") return null;
  const usage = result._tag === "Success" ? result.value : null;

  const partTitle: Record<KovDiskUsagePart, string> = {
    database: gt`Conversations and app state`,
    attachments: gt`Attachments`,
    dictation: gt`Dictation model`,
    logs: gt`Logs`,
    "browser-artifacts": gt`Browser captures`,
    scratch: gt`Threads without a project`,
    caches: gt`Agent caches`,
  };
  const partDescription: Partial<Record<KovDiskUsagePart, string>> = {
    database: gt`Projects, threads and settings. Kov compacts it on its own.`,
    attachments: gt`Files and images sent in threads. Deleting a thread deletes its attachments.`,
    dictation: gt`The local speech model. It downloads again if you turn dictation back on.`,
    logs: gt`Rotated logs are deleted by the cleanup rule below.`,
  };
  const total = usage?.entries.reduce((sum, entry) => sum + entry.bytes, 0) ?? null;

  return (
    <SettingsGroup>
      <SettingsRow
        title={props.showLabel ? props.environment.label : gt`Data folder`}
        description={
          usage ? <span className="select-text wrap-anywhere">{usage.baseDir}</span> : undefined
        }
        control={
          <div className="flex items-center gap-3">
            <span className="text-sm font-medium tabular-nums">
              {total === null ? gt`Measuring…` : formatBytes(total)}
            </span>
            <Button size="xs" variant="outline" disabled={result.waiting} onClick={measureAgain}>
              {gt`Measure again`}
            </Button>
          </div>
        }
      />
      {usage
        ? [...usage.entries]
            .sort((left, right) => right.bytes - left.bytes)
            .map((entry) => (
              <SettingsRow
                key={entry.part}
                title={partTitle[entry.part]}
                description={partDescription[entry.part]}
                control={
                  <span className="text-sm text-muted-foreground tabular-nums">
                    {formatBytes(entry.bytes)}
                  </span>
                }
              />
            ))
        : null}
    </SettingsGroup>
  );
}

function AppCacheRow(props: { readonly clear: () => Promise<void> }) {
  const gt = useGT();
  const bytes = AsyncResult.getOrElse(useAtomValue(appCacheBytesAtom), () => null);
  const readAgain = useAtomRefresh(appCacheBytesAtom);
  const [clearing, setClearing] = useState(false);

  const clear = async () => {
    if (clearing) return;
    setClearing(true);
    try {
      await props.clear();
      toastManager.add({
        type: "success",
        title: gt`App cache cleared`,
        ...(bytes === null ? {} : { description: gt`${{ bytes: formatBytes(bytes) }} freed.` }),
      });
    } catch {
      toastManager.add({ type: "error", title: gt`Could not clear the app cache` });
    } finally {
      setClearing(false);
      readAgain();
    }
  };

  return (
    <SettingsGroup>
      <SettingsRow
        title={gt`App cache`}
        description={gt`Pages and scripts the app keeps to open faster. It refills as you use the app.`}
        control={
          <div className="flex items-center gap-3">
            <span className="text-sm text-muted-foreground tabular-nums">
              {bytes === null ? gt`Measuring…` : formatBytes(bytes)}
            </span>
            <Button
              size="xs"
              variant="outline"
              disabled={clearing || bytes === null}
              onClick={() => void clear()}
            >
              {clearing ? gt`Clearing…` : gt`Clear`}
            </Button>
          </div>
        }
      />
    </SettingsGroup>
  );
}
