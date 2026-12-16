import type { WorkspaceLogEvent } from "@t3tools/contracts";

/** AWS settings a project's `.kov/env/<environment>.env` declares for reading logs. */
export interface AwsLogsSettings {
  readonly profile: string;
  readonly region: string | undefined;
  /** Groups listed in `AWS_LOG_GROUPS`; when empty, the account's groups are listed. */
  readonly groups: ReadonlyArray<string>;
  readonly groupPrefix: string | undefined;
}

const PROFILE_PATTERN = /^[\w.+@-]+$/;
const REGION_PATTERN = /^[a-z]{2}(?:-[a-z]+)+-\d+$/;
const LOG_GROUP_PATTERN = /^[\w.\-/#]+$/;

export const isValidLogGroupName = (name: string) =>
  name.length > 0 && name.length <= 512 && LOG_GROUP_PATTERN.test(name);

export const awsLogsSettingsOf = (
  env: Readonly<Record<string, string>>,
): AwsLogsSettings | undefined => {
  const profile = env.AWS_PROFILE?.trim();
  if (!profile || !PROFILE_PATTERN.test(profile)) return undefined;
  const region = (env.AWS_REGION ?? env.AWS_DEFAULT_REGION)?.trim();
  const prefix = env.AWS_LOG_GROUP_PREFIX?.trim();
  return {
    profile,
    region: region && REGION_PATTERN.test(region) ? region : undefined,
    groups: (env.AWS_LOG_GROUPS ?? "")
      .split(",")
      .map((name) => name.trim())
      .filter(isValidLogGroupName),
    groupPrefix: prefix && isValidLogGroupName(prefix) ? prefix : undefined,
  };
};

const commonArgs = (settings: AwsLogsSettings) => [
  "--profile",
  settings.profile,
  ...(settings.region === undefined ? [] : ["--region", settings.region]),
  "--output",
  "json",
  "--no-cli-pager",
];

export const describeLogGroupsArgs = (settings: AwsLogsSettings) => [
  "logs",
  "describe-log-groups",
  ...(settings.groupPrefix === undefined ? [] : ["--log-group-name-prefix", settings.groupPrefix]),
  "--max-items",
  "500",
  "--query",
  "logGroups[].logGroupName",
  ...commonArgs(settings),
];

export const MAX_LOG_EVENTS = 1000;
export const MAX_LOG_MINUTES = 14 * 24 * 60;

export const filterLogEventsArgs = (
  settings: AwsLogsSettings,
  input: {
    readonly logGroup: string;
    readonly filterPattern: string;
    readonly minutes: number;
    readonly limit: number;
  },
  now: number,
) => {
  const minutes = Math.min(Math.max(Math.round(input.minutes), 1), MAX_LOG_MINUTES);
  const limit = Math.min(Math.max(Math.round(input.limit), 1), MAX_LOG_EVENTS);
  const pattern = input.filterPattern.trim();
  return [
    "logs",
    "filter-log-events",
    "--log-group-name",
    input.logGroup,
    "--start-time",
    String(now - minutes * 60_000),
    ...(pattern === "" ? [] : ["--filter-pattern", pattern]),
    "--max-items",
    String(limit),
    ...commonArgs(settings),
  ];
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** `undefined` when the text is not JSON. */
const parseJson = (text: string, empty: unknown): unknown => {
  if (text.trim() === "") return empty;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** Group names, or `undefined` when the CLI's answer is not what it should be. */
export const parseLogGroupNames = (stdout: string): ReadonlyArray<string> | undefined => {
  const parsed = parseJson(stdout, []);
  if (!Array.isArray(parsed)) return undefined;
  return parsed.filter((name): name is string => typeof name === "string").toSorted();
};

/** Events from `filter-log-events`, newest first. */
export const parseFilterLogEvents = (
  stdout: string,
):
  | { readonly events: ReadonlyArray<WorkspaceLogEvent>; readonly truncated: boolean }
  | undefined => {
  const parsed = parseJson(stdout, {});
  if (!isRecord(parsed)) return undefined;
  const raw = Array.isArray(parsed.events) ? parsed.events : [];
  const events = raw.filter(isRecord).map((event, index) => ({
    id: typeof event.eventId === "string" ? event.eventId : String(index),
    timestamp: typeof event.timestamp === "number" ? event.timestamp : 0,
    stream: typeof event.logStreamName === "string" ? event.logStreamName : "",
    message: typeof event.message === "string" ? event.message.replace(/\s+$/, "") : "",
  }));
  return {
    events: events.toSorted((a, b) => b.timestamp - a.timestamp),
    truncated: typeof parsed.NextToken === "string" && parsed.NextToken !== "",
  };
};

/** The AWS CLI's error, short, with a hint for an expired SSO sign-in. */
export const awsErrorMessage = (stderr: string, profile: string) => {
  const text = stderr.trim();
  if (/sso|token has expired|refresh/i.test(text) && /expired|login/i.test(text)) {
    return `The AWS sign-in for profile "${profile}" expired. Run: aws sso login --profile ${profile}`;
  }
  if (/could not be found|profile .* not found/i.test(text)) {
    return `AWS profile "${profile}" is not configured on this computer.`;
  }
  const line = text.split("\n").find((item) => item.trim() !== "") ?? "";
  return line === "" ? "The AWS CLI failed." : line.slice(0, 400);
};
