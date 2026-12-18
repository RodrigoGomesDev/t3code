import {
  AccountsError,
  type AccountsOpenWebInput,
  type AccountsOpenWebResult,
  type AccountsOverview,
  type ProjectId,
  type ThreadId,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import * as ServerConfig from "../config.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import * as ProcessRunner from "../processRunner.ts";
import {
  type AccountPreset,
  isWebUrl,
  openUrlArgs,
  parseAccountPreset,
  parseAwsProfiles,
  parseChromeProfiles,
  PERSONAL_ACCOUNTS_FILE,
  PROJECT_ACCOUNTS_FILE,
  type ResolvedAccounts,
  resolveAccountEnv,
  resolveChromeProfileDir,
  type SecretCommand,
  summarizePreset,
} from "./accountPresets.logic.ts";

/**
 * Per-project accounts. A project's `.kov/accounts.json` gives its terminals and agents CLI
 * credentials as environment variables, resolved on demand from `gh`, `glab` and the macOS
 * keychain and kept only in memory. Global CLI state (the active `gh` account) is never touched.
 * The personal preset in Kov's home applies its CLI env only to projects without a preset.
 */
export class AccountPresets extends Context.Service<
  AccountPresets,
  {
    /** Variables for a thread's terminals and agents; empty when it has none or on any failure. */
    readonly envForThread: (threadId: ThreadId) => Effect.Effect<Readonly<Record<string, string>>>;
    readonly overview: (projectId: ProjectId) => Effect.Effect<AccountsOverview, AccountsError>;
    readonly openWeb: (
      input: AccountsOpenWebInput,
    ) => Effect.Effect<AccountsOpenWebResult, AccountsError>;
  }
>()("t3/accounts/AccountPresets") {}

/** Resolved secrets live this long, so a burst of terminals runs each CLI once. */
const CACHE_TTL_MS = 3 * 60 * 1000;

interface LoadedPreset {
  readonly preset: AccountPreset;
  readonly resolved: ResolvedAccounts;
}

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const runner = yield* ProcessRunner.ProcessRunner;
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const projects = yield* ProjectStore.ProjectStoreV2;
  const { baseDir } = yield* ServerConfig.ServerConfig;

  const readText = (file: string) =>
    fs.readFileString(file).pipe(
      Effect.map((value): string | null => value),
      Effect.orElseSucceed(() => null),
    );

  const secretCommand: SecretCommand = (command, args) =>
    runner.run({ command, args, timeout: "10 seconds", maxOutputBytes: 64 * 1024 }).pipe(
      Effect.map((result) => {
        const value = result.code === 0 ? result.stdout.trim() : "";
        return value === "" ? null : value;
      }),
      // Never log the result or the error: either can hold a token.
      Effect.orElseSucceed(() => null),
    );

  const awsProfiles = Effect.gen(function* () {
    const home = yield* HostProcess.HomeDirectory;
    const env = yield* HostProcess.Environment;
    const config = yield* readText(env.AWS_CONFIG_FILE ?? path.join(home, ".aws", "config"));
    const credentials = yield* readText(
      env.AWS_SHARED_CREDENTIALS_FILE ?? path.join(home, ".aws", "credentials"),
    );
    return parseAwsProfiles(config ?? "", credentials ?? "");
  });

  const cache = new Map<string, { readonly at: number; readonly value: LoadedPreset | null }>();

  /** A preset file, parsed and resolved; null when the file does not exist. */
  const loadPreset = Effect.fn("AccountPresets.loadPreset")(function* (file: string) {
    const now = yield* Clock.currentTimeMillis;
    const cached = cache.get(file);
    if (cached !== undefined && now - cached.at < CACHE_TTL_MS) return cached.value;
    const source = yield* readText(file);
    let value: LoadedPreset | null = null;
    if (source !== null) {
      const preset = parseAccountPreset(source);
      for (const warning of preset.warnings) {
        yield* Effect.logWarning("Account preset entry skipped", { file, warning });
      }
      const resolved = yield* resolveAccountEnv(preset.cli, secretCommand, yield* awsProfiles);
      value = { preset, resolved };
    }
    cache.set(file, { at: now, value });
    return value;
  });

  const personalFile = path.join(baseDir, PERSONAL_ACCOUNTS_FILE);
  const projectFile = (root: string) => path.join(root, PROJECT_ACCOUNTS_FILE);

  const projectRoot = (projectId: ProjectId) =>
    projects.getShell(projectId).pipe(
      Effect.map((shell) => Option.getOrUndefined(shell)?.workspaceRoot),
      Effect.orElseSucceed(() => undefined),
    );

  const envForThread = Effect.fn("AccountPresets.envForThread")(
    function* (threadId: ThreadId) {
      const thread = yield* projections.getThreadShell(threadId);
      if (thread === null) return {};
      const root = yield* projectRoot(thread.projectId);
      if (root === undefined) return {};
      const own = yield* loadPreset(projectFile(root));
      // Company projects never get personal credentials, even when their preset is empty.
      const preset = own ?? (yield* loadPreset(personalFile));
      return preset?.resolved.env ?? {};
    },
    Effect.catchCause((cause) =>
      Effect.logWarning("Could not resolve account environment", { cause }).pipe(Effect.as({})),
    ),
  );

  const overview = Effect.fn("AccountPresets.overview")(function* (projectId: ProjectId) {
    const root = yield* projectRoot(projectId);
    if (root === undefined) return yield* new AccountsError({ message: "Project not found." });
    // A fresh read each time the user looks, so a fixed token shows as fixed.
    cache.delete(projectFile(root));
    cache.delete(personalFile);
    const own = yield* loadPreset(projectFile(root));
    const personal = yield* loadPreset(personalFile);
    return {
      project: own === null ? null : summarizePreset(own.preset, own.resolved.statuses),
      personal:
        personal === null ? null : summarizePreset(personal.preset, personal.resolved.statuses),
      personalEnvApplies: own === null && personal !== null,
    } satisfies AccountsOverview;
  });

  const openWeb = Effect.fn("AccountPresets.openWeb")(function* (input: AccountsOpenWebInput) {
    if (!isWebUrl(input.url)) {
      return yield* new AccountsError({ message: "Only http and https links can be opened." });
    }
    if ((yield* HostProcess.Platform) !== "darwin") {
      return yield* new AccountsError({ message: "Opening accounts works on macOS only." });
    }
    const open = (args: ReadonlyArray<string>) =>
      runner.run({ command: "open", args, timeout: "15 seconds" }).pipe(
        Effect.map((result) => result.code === 0),
        Effect.orElseSucceed(() => false),
      );
    const openDefault = Effect.fn("AccountPresets.openDefault")(function* (
      warning: AccountsOpenWebResult["warning"],
    ) {
      if (!(yield* open(openUrlArgs(input.url, null)))) {
        return yield* new AccountsError({ message: "Could not open the link." });
      }
      return { warning } satisfies AccountsOpenWebResult;
    });
    if (input.chromeProfile === null) return yield* openDefault(null);
    const home = yield* HostProcess.HomeDirectory;
    const localState = yield* readText(
      path.join(home, "Library", "Application Support", "Google", "Chrome", "Local State"),
    );
    if (localState === null) return yield* openDefault("chrome-not-found");
    const dir = resolveChromeProfileDir(parseChromeProfiles(localState), input.chromeProfile);
    if (dir === null) return yield* openDefault("profile-not-found");
    if (!(yield* open(openUrlArgs(input.url, dir)))) return yield* openDefault("chrome-not-found");
    return { warning: null } satisfies AccountsOpenWebResult;
  });

  return AccountPresets.of({ envForThread, overview, openWeb });
});

export const layer = Layer.effect(AccountPresets, make).pipe(
  Layer.provide(Layer.mergeAll(ProjectStore.layer, ProjectionStore.layer, ProcessRunner.layer)),
);
