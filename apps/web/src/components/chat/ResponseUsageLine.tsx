import type {
  ProviderInstanceId,
  ServerProvider,
  UsageLimitSourceSnapshots,
} from "@t3tools/contracts";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { useGT, useMessages } from "gt-react";
import { GaugeIcon } from "lucide-react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { resolveThreadDetailsLimits } from "./ThreadDetailsUsage.logic";
import { usageLineWindows } from "./ResponseUsageLine.logic";

/**
 * The thread account's limits under the latest response: each window's use and when it resets,
 * so running out never comes as a surprise.
 */
export function ResponseUsageLine({
  providerInstanceId,
  model,
  providers,
  sources,
  timestampFormat,
}: {
  readonly providerInstanceId: ProviderInstanceId | null;
  readonly model: string | null;
  readonly providers: readonly ServerProvider[];
  readonly sources: UsageLimitSourceSnapshots;
  readonly timestampFormat: TimestampFormat;
}) {
  const gt = useGT();
  const m = useMessages();
  const now = Date.parse(useNowMinute());
  const limits = resolveThreadDetailsLimits(providerInstanceId, model, providers, sources, now);
  const windows = usageLineWindows(limits, now);
  if (windows.length === 0) return null;
  const account = providers.find((provider) => provider.instanceId === providerInstanceId);
  const accountName = account?.displayName ?? account?.auth.label ?? null;
  return (
    <div className="chat-content-lane">
      <p
        className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-1 pt-1 text-2xs text-muted-foreground/80"
        aria-label={gt`Usage limits`}
      >
        <GaugeIcon aria-hidden="true" className="size-3 shrink-0" />
        {accountName === null ? null : <span className="font-medium">{accountName}</span>}
        {windows.map((window) => (
          <span
            key={window.id}
            className={
              window.usedPercent >= 90
                ? "text-destructive-foreground"
                : window.usedPercent >= 75
                  ? "text-warning-foreground"
                  : undefined
            }
          >
            {gt`${{ window: window.label }} ${{ percent: window.usedPercent }}% used`}
            {window.resetsAt === null
              ? null
              : ` · ${gt`resets ${{
                  time: formatUpcomingTimestamp(
                    window.resetsAt,
                    timestampFormat,
                    now,
                    undefined,
                    m,
                  ),
                }}`}`}
          </span>
        ))}
      </p>
    </div>
  );
}
