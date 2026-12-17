import type { ThreadDetailsLimits } from "./ThreadDetailsUsage.logic";

export interface UsageLineWindow {
  readonly id: string;
  readonly label: string;
  readonly usedPercent: number;
  /** The next reset still ahead, or null when none is known. */
  readonly resetsAt: string | null;
}

/** One entry per limit window, from a single account or a pool of accounts. */
export function usageLineWindows(
  limits: ThreadDetailsLimits | null,
  now: number,
): readonly UsageLineWindow[] {
  if (limits === null) return [];
  if (limits.kind === "instance") {
    return limits.limits.windows.map((window) => {
      const at = window.resetsAt === undefined ? Number.NaN : Date.parse(window.resetsAt);
      return {
        id: window.id,
        label: window.label,
        usedPercent: Math.round(Math.max(0, Math.min(100, window.usedPercent))),
        resetsAt: Number.isFinite(at) && at > now ? window.resetsAt! : null,
      };
    });
  }
  return limits.windows.map((window) => {
    const next = window.resets
      .map((reset) => reset.at)
      .filter((at) => at > now)
      .toSorted((left, right) => left - right)[0];
    return {
      id: window.id,
      label: window.label,
      usedPercent: Math.round(Math.max(0, Math.min(100, window.usedPercent))),
      resetsAt: next === undefined ? null : new Date(next).toISOString(),
    };
  });
}
