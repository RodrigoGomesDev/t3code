import type {
  AccountCliKind,
  AccountCliSummary,
  AccountPresetSummary,
  AccountStatus,
  AccountWebLink,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";

/** Where a project keeps its account preset, relative to its root. */
export const PROJECT_ACCOUNTS_FILE = ".kov/accounts.json";
/** The personal preset's file name, in Kov's home folder. */
export const PERSONAL_ACCOUNTS_FILE = "accounts.json";

export type CliAccount =
  | { readonly kind: "github"; readonly user: string }
  | { readonly kind: "gitlab"; readonly host: string; readonly user: string | null }
  | { readonly kind: "aws"; readonly profile: string; readonly region: string | null }
  | { readonly kind: "supabase"; readonly keychain: string }
  | { readonly kind: "env"; readonly name: string; readonly keychain: string };

export interface WebAccount {
  readonly label: string;
  readonly url: string;
  readonly chromeProfile: string | null;
}

export interface AccountPreset {
  readonly name: string | null;
  readonly chromeProfile: string | null;
  readonly cli: ReadonlyArray<CliAccount>;
  readonly web: ReadonlyArray<WebAccount>;
  readonly warnings: ReadonlyArray<string>;
}

const MAX_ACCOUNTS = 100;
const MAX_TEXT = 200;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** Names a preset must not replace: the shell and Kov itself depend on them. */
const RESERVED_ENV_NAMES = new Set(["PATH", "HOME", "SHELL", "USER", "LOGNAME", "TMPDIR", "PWD"]);

const text = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" || trimmed.length > MAX_TEXT ? null : trimmed;
};

/** http(s) URLs only: a preset must not open files or other schemes. */
export const isWebUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

const parseAccount = (
  item: unknown,
  where: string,
): { readonly cli?: CliAccount; readonly web?: WebAccount; readonly warning?: string } => {
  if (typeof item !== "object" || item === null || Array.isArray(item)) {
    return { warning: `${where}: not an object, skipped.` };
  }
  const record = item as Record<string, unknown>;
  const kind = text(record.kind);
  const need = (field: string) => ({ warning: `${where}: "${kind}" needs "${field}", skipped.` });
  switch (kind) {
    case "github": {
      const user = text(record.user);
      return user === null ? need("user") : { cli: { kind, user } };
    }
    case "gitlab": {
      const host = text(record.host) ?? "gitlab.com";
      return { cli: { kind, host, user: text(record.user) } };
    }
    case "aws": {
      const profile = text(record.profile);
      return profile === null
        ? need("profile")
        : { cli: { kind, profile, region: text(record.region) } };
    }
    case "supabase": {
      const keychain = text(record.keychain);
      return keychain === null ? need("keychain") : { cli: { kind, keychain } };
    }
    case "env": {
      const name = text(record.name);
      const keychain = text(record.keychain);
      if (name === null) return need("name");
      if (keychain === null) return need("keychain");
      if (!ENV_NAME.test(name) || RESERVED_ENV_NAMES.has(name.toUpperCase())) {
        return { warning: `${where}: "${name}" cannot be set by a preset, skipped.` };
      }
      if (name.toUpperCase().startsWith("T3CODE_")) {
        return { warning: `${where}: "${name}" cannot be set by a preset, skipped.` };
      }
      return { cli: { kind, name, keychain } };
    }
    case "web": {
      const label = text(record.label);
      const url = text(record.url);
      if (label === null) return need("label");
      if (url === null) return need("url");
      if (!isWebUrl(url))
        return { warning: `${where}: "${label}" is not an http(s) link, skipped.` };
      return { web: { label, url, chromeProfile: text(record.chromeProfile) } };
    }
    case null:
      return { warning: `${where}: no "kind", skipped.` };
    default:
      return { warning: `${where}: unknown kind "${kind}", skipped.` };
  }
};

/**
 * A preset file's contents. Unknown fields are ignored and each invalid entry is skipped with a
 * warning, so one typo never drops the whole preset. A file that is not JSON is an empty preset
 * with a warning: it still counts as the project's own, so personal credentials stay out.
 */
export const parseAccountPreset = (source: string): AccountPreset => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    return { name: null, chromeProfile: null, cli: [], web: [], warnings: ["Not valid JSON."] };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { name: null, chromeProfile: null, cli: [], web: [], warnings: ["Not a JSON object."] };
  }
  const record = parsed as Record<string, unknown>;
  const warnings: string[] = [];
  const cli: CliAccount[] = [];
  const web: WebAccount[] = [];
  const accounts = record.accounts ?? [];
  if (!Array.isArray(accounts)) {
    warnings.push(`"accounts" is not a list.`);
  } else {
    for (const [index, item] of accounts.slice(0, MAX_ACCOUNTS).entries()) {
      const result = parseAccount(item, `accounts[${index}]`);
      if (result.cli) cli.push(result.cli);
      if (result.web) web.push(result.web);
      if (result.warning) warnings.push(result.warning);
    }
  }
  return {
    name: text(record.name),
    chromeProfile: text(record.chromeProfile),
    cli,
    web,
    warnings,
  };
};

/**
 * Runs a CLI without a shell and returns its trimmed stdout, or null when it fails or prints
 * nothing. The resolver never sees exit codes or stderr, so nothing it logs can carry a secret.
 */
export type SecretCommand = (
  command: string,
  args: ReadonlyArray<string>,
) => Effect.Effect<string | null>;

export interface ResolvedAccounts {
  readonly env: Readonly<Record<string, string>>;
  readonly statuses: ReadonlyArray<AccountStatus>;
}

const keychainLookup = (service: string) => ["find-generic-password", "-s", service, "-w"] as const;

/**
 * The environment a preset's CLI accounts give a terminal or agent, and each account's status,
 * in the preset's order. `awsProfiles` are the profiles the AWS config files define.
 */
export const resolveAccountEnv = Effect.fn("accounts.resolveAccountEnv")(function* (
  accounts: ReadonlyArray<CliAccount>,
  run: SecretCommand,
  awsProfiles: ReadonlySet<string>,
) {
  const env: Record<string, string> = {};
  const statuses: AccountStatus[] = [];
  for (const account of accounts) {
    switch (account.kind) {
      case "github": {
        const token = yield* run("gh", ["auth", "token", "--user", account.user]);
        if (token !== null) {
          env.GH_TOKEN = token;
          env.GITHUB_TOKEN = token;
        }
        statuses.push(token === null ? "missing" : "ok");
        break;
      }
      case "gitlab": {
        const token = yield* run("glab", ["config", "get", "token", "--host", account.host]);
        if (token !== null) {
          env.GITLAB_TOKEN = token;
          if (account.host !== "gitlab.com") env.GITLAB_HOST = account.host;
        }
        statuses.push(token === null ? "missing" : "ok");
        break;
      }
      case "aws": {
        // Set even when the profile is missing: a failing CLI beats another account's defaults.
        env.AWS_PROFILE = account.profile;
        if (account.region !== null) {
          env.AWS_REGION = account.region;
          env.AWS_DEFAULT_REGION = account.region;
        }
        statuses.push(awsProfiles.has(account.profile) ? "ok" : "not-found");
        break;
      }
      case "supabase":
      case "env": {
        const value = yield* run("security", keychainLookup(account.keychain));
        if (value !== null)
          env[account.kind === "env" ? account.name : "SUPABASE_ACCESS_TOKEN"] = value;
        statuses.push(value === null ? "missing" : "ok");
        break;
      }
    }
  }
  return { env, statuses } satisfies ResolvedAccounts;
});

/** Profile names the AWS `config` (`[profile x]`, `[default]`) and `credentials` (`[x]`) define. */
export const parseAwsProfiles = (configText: string, credentialsText: string): Set<string> => {
  const profiles = new Set<string>();
  for (const line of configText.split(/\r?\n/)) {
    const match = /^\s*\[\s*(?:profile\s+)?([^\]\s]+)\s*\]\s*$/.exec(line);
    if (match?.[1]) profiles.add(match[1]);
  }
  for (const line of credentialsText.split(/\r?\n/)) {
    const match = /^\s*\[\s*([^\]\s]+)\s*\]\s*$/.exec(line);
    if (match?.[1]) profiles.add(match[1]);
  }
  return profiles;
};

const cliLabel = (account: CliAccount): { label: string; detail: string | null } => {
  switch (account.kind) {
    case "github":
      return { label: account.user, detail: null };
    case "gitlab":
      return {
        label: account.user ?? account.host,
        detail: account.user === null ? null : account.host,
      };
    case "aws":
      return { label: account.profile, detail: account.region };
    case "supabase":
      return { label: account.keychain, detail: "SUPABASE_ACCESS_TOKEN" };
    case "env":
      return { label: account.name, detail: account.keychain };
  }
};

/** What the client may see of a preset: logins and statuses, never values. */
export const summarizePreset = (
  preset: AccountPreset,
  statuses: ReadonlyArray<AccountStatus>,
): AccountPresetSummary => ({
  name: preset.name,
  chromeProfile: preset.chromeProfile,
  cli: preset.cli.map((account, index): AccountCliSummary => ({
    kind: account.kind satisfies AccountCliKind,
    ...cliLabel(account),
    status: statuses[index] ?? "missing",
  })),
  web: preset.web.map((link): AccountWebLink => ({
    label: link.label,
    url: link.url,
    chromeProfile: link.chromeProfile ?? preset.chromeProfile,
  })),
  warnings: preset.warnings,
});

export interface ChromeProfile {
  readonly dir: string;
  readonly name: string;
}

/** Profiles in Chrome's `Local State`: `profile.info_cache.<dir>.name`. */
export const parseChromeProfiles = (localState: string): ChromeProfile[] => {
  try {
    const parsed: unknown = JSON.parse(localState);
    const cache = (parsed as { profile?: { info_cache?: unknown } } | null)?.profile?.info_cache;
    if (typeof cache !== "object" || cache === null) return [];
    return Object.entries(cache).flatMap(([dir, info]) => {
      const name = (info as { name?: unknown } | null)?.name;
      return [{ dir, name: typeof name === "string" ? name : dir }];
    });
  } catch {
    return [];
  }
};

/** The profile folder a preset names, by folder name first, then by display name. */
export const resolveChromeProfileDir = (
  profiles: ReadonlyArray<ChromeProfile>,
  reference: string,
): string | null => {
  const wanted = reference.trim();
  const lower = wanted.toLowerCase();
  return (
    profiles.find((profile) => profile.dir === wanted)?.dir ??
    profiles.find((profile) => profile.name === wanted)?.dir ??
    profiles.find((profile) => profile.name.toLowerCase() === lower)?.dir ??
    profiles.find((profile) => profile.dir.toLowerCase() === lower)?.dir ??
    null
  );
};

/** `open` arguments for a URL in a Chrome profile, or in the default browser. */
export const openUrlArgs = (url: string, profileDir: string | null): string[] =>
  profileDir === null
    ? [url]
    : ["-na", "Google Chrome", "--args", `--profile-directory=${profileDir}`, url];
