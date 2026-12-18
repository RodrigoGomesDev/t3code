import * as Schema from "effect/Schema";

import { ProjectId } from "./baseSchemas.ts";

/**
 * Accounts a project's `.kov/accounts.json` (or the personal one in Kov's home) names. CLI
 * accounts reach the project's terminals and agents as environment variables; web accounts open
 * in a Chrome profile. Secrets never leave the server: these shapes carry logins and statuses.
 */
export const AccountCliKind = Schema.Literals(["github", "gitlab", "aws", "supabase", "env"]);
export type AccountCliKind = typeof AccountCliKind.Type;

/** `missing`: no token or keychain entry; `not-found`: the AWS profile is not configured. */
export const AccountStatus = Schema.Literals(["ok", "missing", "not-found"]);
export type AccountStatus = typeof AccountStatus.Type;

export const AccountCliSummary = Schema.Struct({
  kind: AccountCliKind,
  /** Login, AWS profile, keychain entry or variable name. */
  label: Schema.String,
  /** Host, region or the variable set, when there is one. */
  detail: Schema.NullOr(Schema.String),
  status: AccountStatus,
});
export type AccountCliSummary = typeof AccountCliSummary.Type;

export const AccountWebLink = Schema.Struct({
  label: Schema.String,
  url: Schema.String,
  /** The link's own profile, else the preset's; null opens the default browser. */
  chromeProfile: Schema.NullOr(Schema.String),
});
export type AccountWebLink = typeof AccountWebLink.Type;

export const AccountPresetSummary = Schema.Struct({
  name: Schema.NullOr(Schema.String),
  chromeProfile: Schema.NullOr(Schema.String),
  cli: Schema.Array(AccountCliSummary),
  web: Schema.Array(AccountWebLink),
  /** Entries the file has that were skipped, in plain words. */
  warnings: Schema.Array(Schema.String),
});
export type AccountPresetSummary = typeof AccountPresetSummary.Type;

export const AccountsOverviewInput = Schema.Struct({ projectId: ProjectId });
export type AccountsOverviewInput = typeof AccountsOverviewInput.Type;

export const AccountsOverview = Schema.Struct({
  project: Schema.NullOr(AccountPresetSummary),
  personal: Schema.NullOr(AccountPresetSummary),
  /** True when the project has no preset, so its terminals and agents get the personal CLI env. */
  personalEnvApplies: Schema.Boolean,
});
export type AccountsOverview = typeof AccountsOverview.Type;

export const AccountsOpenWebInput = Schema.Struct({
  url: Schema.String,
  chromeProfile: Schema.NullOr(Schema.String),
});
export type AccountsOpenWebInput = typeof AccountsOpenWebInput.Type;

export const AccountsOpenWebResult = Schema.Struct({
  /** Set when the link opened in the default browser instead of the Chrome profile. */
  warning: Schema.NullOr(Schema.Literals(["chrome-not-found", "profile-not-found"])),
});
export type AccountsOpenWebResult = typeof AccountsOpenWebResult.Type;

export class AccountsError extends Schema.TaggedError<AccountsError>()("AccountsError", {
  message: Schema.String,
}) {}
