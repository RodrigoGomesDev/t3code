import { describe, expect, it } from "vite-plus/test";

import { usageLineWindows } from "./ResponseUsageLine.logic";

const NOW = Date.parse("2026-12-17T12:00:00.000Z");

describe("usageLineWindows", () => {
  it("lists each window's use and only resets still ahead", () => {
    expect(
      usageLineWindows(
        {
          kind: "instance",
          limits: {
            checkedAt: "2026-12-17T11:59:00.000Z",
            windows: [
              {
                id: "five_hour",
                kind: "session",
                label: "5-hour",
                usedPercent: 41.6,
                resetsAt: "2026-12-17T15:00:00.000Z",
              },
              {
                id: "seven_day",
                kind: "weekly",
                label: "Weekly",
                usedPercent: 61,
                resetsAt: "2026-12-17T09:00:00.000Z",
              },
            ],
          },
        },
        NOW,
      ),
    ).toEqual([
      { id: "five_hour", label: "5-hour", usedPercent: 42, resetsAt: "2026-12-17T15:00:00.000Z" },
      { id: "seven_day", label: "Weekly", usedPercent: 61, resetsAt: null },
    ]);
  });

  it("shows nothing without limits", () => {
    expect(usageLineWindows(null, NOW)).toEqual([]);
  });
});
