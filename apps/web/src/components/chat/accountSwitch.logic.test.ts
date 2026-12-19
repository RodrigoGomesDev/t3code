import { ProviderDriverKind, ProviderInstanceId, type ServerProvider } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import type { ProviderInstanceEntry } from "../../providerInstances";
import { accountSwitchTargets, hasExhaustedLimit } from "./accountSwitch.logic";

const NOW = Date.parse("2026-12-17T12:00:00.000Z");
const LATER = "2026-12-17T15:00:00.000Z";
const EARLIER = "2026-12-17T09:00:00.000Z";

function entry(
  id: string,
  overrides: {
    readonly group?: string | undefined;
    readonly driver?: string;
    readonly enabled?: boolean;
    readonly auth?: "authenticated" | "unauthenticated";
    readonly email?: string;
    readonly used?: number;
    readonly resetsAt?: string;
  } = {},
): ProviderInstanceEntry {
  const usageLimits =
    overrides.used === undefined
      ? undefined
      : {
          checkedAt: "2026-12-17T11:00:00.000Z",
          windows: [
            {
              id: "five_hour",
              kind: "session" as const,
              label: "5-hour",
              usedPercent: overrides.used,
              ...(overrides.resetsAt === undefined ? {} : { resetsAt: overrides.resetsAt }),
            },
          ],
        };
  const snapshot = {
    auth: {
      status: overrides.auth ?? "authenticated",
      ...(overrides.email === undefined ? {} : { email: overrides.email }),
    },
    ...(usageLimits === undefined ? {} : { usageLimits }),
  } as unknown as ServerProvider;
  return {
    instanceId: ProviderInstanceId.make(id),
    driverKind: ProviderDriverKind.make(overrides.driver ?? "claudeAgent"),
    displayName: id,
    continuationGroupKey: "group" in overrides ? overrides.group : "claude:home:/main",
    enabled: overrides.enabled ?? true,
    installed: true,
    status: "ready",
    isDefault: id === "claudeAgent",
    isAvailable: true,
    snapshot,
    models: [],
  };
}

describe("hasExhaustedLimit", () => {
  it("counts a used-up window until it resets", () => {
    const limits = (used: number, resetsAt?: string) => ({
      checkedAt: EARLIER,
      windows: [
        {
          id: "w",
          kind: "weekly" as const,
          label: "Weekly",
          usedPercent: used,
          ...(resetsAt ? { resetsAt } : {}),
        },
      ],
    });
    expect(hasExhaustedLimit(limits(100, LATER), NOW)).toBe(true);
    expect(hasExhaustedLimit(limits(100), NOW)).toBe(true);
    expect(hasExhaustedLimit(limits(100, EARLIER), NOW)).toBe(false);
    expect(hasExhaustedLimit(limits(80, LATER), NOW)).toBe(false);
    expect(hasExhaustedLimit(undefined, NOW)).toBe(false);
  });
});

describe("accountSwitchTargets", () => {
  it("offers other signed-in accounts that share the conversations, most room first", () => {
    const entries = [
      entry("claudeAgent", { used: 100, resetsAt: LATER }),
      entry("work", { used: 70 }),
      entry("personal", { used: 10 }),
      entry("spent", { used: 100, resetsAt: LATER }),
      entry("signedOut", { auth: "unauthenticated" }),
      entry("offForProject", { enabled: false }),
      entry("ownHistory", { group: "claude:home:/other" }),
      entry("codex", { driver: "codex" }),
    ];
    expect(
      accountSwitchTargets(entries, ProviderInstanceId.make("claudeAgent"), NOW).map(
        (target) => target.instanceId,
      ),
    ).toEqual(["personal", "work"]);
  });

  it("offers nothing when the thread's account shares no conversations", () => {
    const entries = [entry("claudeAgent", { group: undefined }), entry("work")];
    expect(accountSwitchTargets(entries, ProviderInstanceId.make("claudeAgent"), NOW)).toEqual([]);
    expect(accountSwitchTargets(entries, null, NOW)).toEqual([]);
  });
  it("skips another instance on the same sign-in", () => {
    const targets = accountSwitchTargets(
      [
        entry("claudeAgent", { used: 100, resetsAt: LATER, email: "me@one.example" }),
        entry("claude_same", { email: "ME@one.example" }),
        entry("claude_other", { email: "me@two.example" }),
      ],
      ProviderInstanceId.make("claudeAgent"),
      NOW,
    );
    expect(targets.map((target) => target.instanceId)).toEqual(["claude_other"]);
  });
});
