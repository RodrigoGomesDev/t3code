import type { ProviderInstanceId, ServerProviderUsageLimits } from "@t3tools/contracts";

import { isProviderInstancePickerReady, type ProviderInstanceEntry } from "../../providerInstances";

/** A limit window used up that has not reset yet, or reports no reset at all. */
export function hasExhaustedLimit(
  limits: ServerProviderUsageLimits | undefined,
  now: number,
): boolean {
  return (limits?.windows ?? []).some((window) => {
    if (window.usedPercent < 100) return false;
    if (window.resetsAt === undefined) return true;
    const resetsAt = Date.parse(window.resetsAt);
    return !Number.isFinite(resetsAt) || resetsAt > now;
  });
}

/** The percent left in the tightest window; unknown limits count as full. */
function remainingOf(limits: ServerProviderUsageLimits | undefined): number {
  const windows = limits?.windows ?? [];
  if (windows.length === 0) return 100;
  return Math.min(...windows.map((window) => 100 - window.usedPercent));
}

/**
 * Other accounts that can take over this thread with its context: same driver, the same shared
 * conversations, turned on for the project, signed in and not out of usage. Most room first.
 */
export function accountSwitchTargets(
  entries: readonly ProviderInstanceEntry[],
  currentInstanceId: ProviderInstanceId | null | undefined,
  now: number,
): readonly ProviderInstanceEntry[] {
  const current = entries.find((entry) => entry.instanceId === currentInstanceId);
  if (current === undefined || current.continuationGroupKey === undefined) return [];
  return entries
    .filter(
      (entry) =>
        entry.instanceId !== current.instanceId &&
        entry.driverKind === current.driverKind &&
        entry.continuationGroupKey === current.continuationGroupKey &&
        entry.enabled &&
        entry.snapshot.auth.status !== "unauthenticated" &&
        isProviderInstancePickerReady(entry) &&
        !hasExhaustedLimit(entry.snapshot.usageLimits, now),
    )
    .toSorted(
      (left, right) =>
        remainingOf(right.snapshot.usageLimits) - remainingOf(left.snapshot.usageLimits),
    );
}
