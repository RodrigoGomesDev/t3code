import type { ClaudeSettings } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import { expandHomePath } from "@t3tools/provider-core/server/pathExpansion";
import * as HostProcess from "@t3tools/shared/HostProcess";

/**
 * Entries an account folder links from the shared Claude home. Sessions and their file history let a
 * thread resume under another account; the rest keeps instructions, skills and plugins identical.
 * Everything else stays in the account folder: .claude.json, the sign-in, managed policy, caches.
 */
export const CLAUDE_SHARED_ENTRIES = [
  "projects",
  "file-history",
  "todos",
  "plans",
  "session-env",
  "shell-snapshots",
  "paste-cache",
  "history.jsonl",
  "CLAUDE.md",
  "settings.json",
  "skills",
  "agents",
  "commands",
  "output-styles",
  "hooks",
  "plugins",
] as const;

// Resuming needs these even before the shared home has written them.
const CLAUDE_SHARED_DIRECTORIES = new Set<string>(["projects", "file-history"]);

export class ClaudeSharedHomeError extends Schema.TaggedError<ClaudeSharedHomeError>()(
  "ClaudeSharedHomeError",
  {
    operation: Schema.Literals(["conflict", "makeDirectory", "readLink", "remove", "symlink"]),
    path: Schema.String,
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    return this.operation === "conflict"
      ? `The Claude account folder '${this.path}' must differ from the folder it shares.`
      : `Could not ${this.operation} '${this.path}' while linking the Claude account folder.`;
  }
}

export interface ClaudeSharedHomeLayout {
  readonly accountHomePath: string;
  readonly sharedHomePath: string;
}

/** The account folder and the home it shares, or null when the instance shares nothing. */
export const resolveClaudeSharedHomeLayout = Effect.fn("resolveClaudeSharedHomeLayout")(function* (
  config: Pick<ClaudeSettings, "homePath" | "sharedHomePath">,
): Effect.fn.Return<ClaudeSharedHomeLayout | null, never, Path.Path> {
  const shared = config.sharedHomePath.trim();
  const account = config.homePath.trim();
  if (shared.length === 0 || account.length === 0) return null;
  const path = yield* Path.Path;
  const home = yield* HostProcess.HomeDirectory;
  return {
    accountHomePath: path.resolve(expandHomePath(account, home)),
    sharedHomePath: path.resolve(expandHomePath(shared, home)),
  };
});

type LinkState = "missing" | "file" | { readonly target: string };

const readLinkState = (fileSystem: FileSystem.FileSystem, linkPath: string) =>
  fileSystem.readLink(linkPath).pipe(
    Effect.map((target): LinkState => ({ target })),
    Effect.catchTags({
      PlatformError: (cause) =>
        cause.reason._tag === "NotFound"
          ? Effect.succeed<LinkState>("missing")
          : fileSystem.exists(linkPath).pipe(
              Effect.map((exists): LinkState => (exists ? "file" : "missing")),
              Effect.mapError(
                () => new ClaudeSharedHomeError({ operation: "readLink", path: linkPath, cause }),
              ),
            ),
    }),
  );

/**
 * Links the shared entries into the account folder. A real file already in the account folder is
 * left alone: it is that account's own copy, and replacing it would lose data.
 */
export const linkClaudeSharedHome = Effect.fn("linkClaudeSharedHome")(function* (
  layout: ClaudeSharedHomeLayout,
): Effect.fn.Return<void, ClaudeSharedHomeError, FileSystem.FileSystem | Path.Path> {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const realOrSelf = (value: string) =>
    fileSystem.realPath(value).pipe(Effect.orElseSucceed(() => value));
  if ((yield* realOrSelf(layout.accountHomePath)) === (yield* realOrSelf(layout.sharedHomePath))) {
    return yield* new ClaudeSharedHomeError({
      operation: "conflict",
      path: layout.accountHomePath,
    });
  }
  const makeDirectory = (directory: string) =>
    fileSystem
      .makeDirectory(directory, { recursive: true })
      .pipe(
        Effect.mapError(
          (cause) =>
            new ClaudeSharedHomeError({ operation: "makeDirectory", path: directory, cause }),
        ),
      );
  yield* makeDirectory(layout.accountHomePath);
  yield* Effect.forEach(
    CLAUDE_SHARED_ENTRIES,
    Effect.fnUntraced(function* (entry) {
      const target = path.join(layout.sharedHomePath, entry);
      const link = path.join(layout.accountHomePath, entry);
      if (CLAUDE_SHARED_DIRECTORIES.has(entry)) {
        yield* makeDirectory(target);
      } else if (!(yield* fileSystem.exists(target).pipe(Effect.orElseSucceed(() => false)))) {
        return;
      }
      const state = yield* readLinkState(fileSystem, link);
      if (state === "file") return;
      if (state !== "missing") {
        if (path.resolve(path.dirname(link), state.target) === target) return;
        yield* fileSystem
          .remove(link)
          .pipe(
            Effect.mapError(
              (cause) => new ClaudeSharedHomeError({ operation: "remove", path: link, cause }),
            ),
          );
      }
      yield* fileSystem
        .symlink(target, link)
        .pipe(
          Effect.mapError(
            (cause) => new ClaudeSharedHomeError({ operation: "symlink", path: link, cause }),
          ),
        );
    }),
    { discard: true },
  );
});
