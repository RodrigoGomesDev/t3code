import { assert, describe, it } from "@effect/vitest";

import { applyKovDiskCacheLimit, KOV_DISK_CACHE_BYTES } from "./kovDiskCacheLimit.ts";

const commandLine = (existing: ReadonlyArray<string>) => {
  const appended: Array<readonly [string, string]> = [];
  return {
    appended,
    hasSwitch: (name: string) => existing.includes(name),
    appendSwitch: (name: string, value: string) => {
      appended.push([name, value]);
    },
  };
};

describe("applyKovDiskCacheLimit", () => {
  it("caps the HTTP cache at 256 MB", () => {
    const line = commandLine([]);
    applyKovDiskCacheLimit(line);
    assert.deepStrictEqual(line.appended, [["disk-cache-size", String(KOV_DISK_CACHE_BYTES)]]);
    assert.strictEqual(KOV_DISK_CACHE_BYTES, 268_435_456);
  });

  it("keeps a size given at launch", () => {
    const line = commandLine(["disk-cache-size"]);
    applyKovDiskCacheLimit(line);
    assert.deepStrictEqual(line.appended, []);
  });
});
