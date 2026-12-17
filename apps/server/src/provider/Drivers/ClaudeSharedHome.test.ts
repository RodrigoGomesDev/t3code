import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { makeClaudeContinuationGroupKey } from "./ClaudeHome.ts";
import { linkClaudeSharedHome, resolveClaudeSharedHomeLayout } from "./ClaudeSharedHome.ts";

it.layer(NodeServices.layer)("ClaudeSharedHome", (it) => {
  describe("account folders that share a Claude home", () => {
    it.effect("shares nothing unless both folders are set", () =>
      Effect.gen(function* () {
        expect(
          yield* resolveClaudeSharedHomeLayout({ homePath: "", sharedHomePath: "~/.claude" }),
        ).toBeNull();
        expect(
          yield* resolveClaudeSharedHomeLayout({ homePath: "~/.claude-b", sharedHomePath: "" }),
        ).toBeNull();
      }),
    );

    it.effect("links sessions and settings, keeps the account's own files, resumes together", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-claude-shared-" });
        const shared = path.join(root, "main");
        const account = path.join(root, "accounts", "work");
        yield* fileSystem.makeDirectory(path.join(shared, "skills"), { recursive: true });
        yield* fileSystem.writeFileString(path.join(shared, "settings.json"), "{}");
        yield* fileSystem.writeFileString(path.join(shared, ".claude.json"), "{}");
        yield* fileSystem.writeFileString(path.join(shared, "policy-limits.json"), "{}");
        yield* fileSystem.makeDirectory(account, { recursive: true });
        yield* fileSystem.writeFileString(path.join(account, "CLAUDE.md"), "own");
        yield* fileSystem.writeFileString(path.join(shared, "CLAUDE.md"), "shared");

        const layout = yield* resolveClaudeSharedHomeLayout({
          homePath: account,
          sharedHomePath: shared,
        });
        expect(layout).not.toBeNull();
        yield* linkClaudeSharedHome(layout!);
        // Running it again keeps the same links.
        yield* linkClaudeSharedHome(layout!);

        expect(yield* fileSystem.readLink(path.join(account, "projects"))).toBe(
          path.join(shared, "projects"),
        );
        expect(yield* fileSystem.exists(path.join(shared, "projects"))).toBe(true);
        expect(yield* fileSystem.readLink(path.join(account, "settings.json"))).toBe(
          path.join(shared, "settings.json"),
        );
        expect(yield* fileSystem.readLink(path.join(account, "skills"))).toBe(
          path.join(shared, "skills"),
        );
        // Sign-in, account config and managed policy stay per account.
        expect(yield* fileSystem.exists(path.join(account, ".claude.json"))).toBe(false);
        expect(yield* fileSystem.exists(path.join(account, "policy-limits.json"))).toBe(false);
        // An existing real file is the account's own copy.
        expect(yield* fileSystem.readFileString(path.join(account, "CLAUDE.md"))).toBe("own");
        // Entries the shared home lacks are not linked.
        expect(yield* fileSystem.exists(path.join(account, "agents"))).toBe(false);

        const realShared = yield* fileSystem.realPath(shared);
        expect(
          yield* makeClaudeContinuationGroupKey({ homePath: account, sharedHomePath: shared }),
        ).toBe(`claude:home:${realShared}`);
        expect(yield* makeClaudeContinuationGroupKey({ homePath: shared })).toBe(
          `claude:home:${realShared}`,
        );
      }),
    );

    it.effect("refuses to link a folder to itself", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const root = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-claude-shared-" });
        const error = yield* linkClaudeSharedHome({
          accountHomePath: root,
          sharedHomePath: root,
        }).pipe(Effect.flip);
        expect(error.operation).toBe("conflict");
      }),
    );
  });
});
