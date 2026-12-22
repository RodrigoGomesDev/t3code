// oxlint-disable effecttsgo/node-builtin-import -- the test builds a real folder tree to measure
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { assert, describe, it } from "@effect/vitest";

import { kovDiskUsageParts, measurePath } from "./KovDiskUsage.ts";

describe("measurePath", () => {
  it("adds up files in nested folders without following links", async () => {
    const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "kov-disk-"));
    try {
      NodeFS.mkdirSync(NodePath.join(root, "a", "b"), { recursive: true });
      NodeFS.writeFileSync(NodePath.join(root, "one.txt"), "12345");
      NodeFS.writeFileSync(NodePath.join(root, "a", "b", "two.txt"), "123");
      const outside = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "kov-disk-outside-"));
      NodeFS.writeFileSync(NodePath.join(outside, "big.txt"), "x".repeat(1000));
      NodeFS.symlinkSync(outside, NodePath.join(root, "link"));
      assert.strictEqual(await measurePath(root), 8);
      NodeFS.rmSync(outside, { recursive: true, force: true });
    } finally {
      NodeFS.rmSync(root, { recursive: true, force: true });
    }
  });

  it("counts a missing path as nothing", async () => {
    assert.strictEqual(await measurePath("/nonexistent/kov/disk/usage"), 0);
  });
});

describe("kovDiskUsageParts", () => {
  it("measures the database with its write-ahead log", () => {
    const parts = kovDiskUsageParts({
      baseDir: "/home/me/.kov",
      stateDir: "/home/me/.kov/userdata",
      dbPath: "/home/me/.kov/userdata/statev2.sqlite",
      attachmentsDir: "/home/me/.kov/userdata/attachments",
      logsDir: "/home/me/.kov/userdata/logs",
      browserArtifactsDir: "/home/me/.kov/userdata/browser-artifacts",
    });
    assert.deepStrictEqual(parts[0], {
      part: "database",
      paths: [
        "/home/me/.kov/userdata/statev2.sqlite",
        "/home/me/.kov/userdata/statev2.sqlite-wal",
        "/home/me/.kov/userdata/statev2.sqlite-shm",
      ],
    });
    assert.deepStrictEqual(
      parts.map(({ part }) => part),
      ["database", "attachments", "dictation", "logs", "browser-artifacts", "scratch", "caches"],
    );
  });
});
