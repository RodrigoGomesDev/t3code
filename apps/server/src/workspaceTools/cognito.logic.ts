import type { WorkspaceCognitoUser } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

export interface CognitoPool {
  readonly id: string;
  readonly name: string;
}

const POOL_ID_PATTERN = /^[\w-]+_[0-9a-zA-Z]+$/;
const SUB_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Users listed per pool; a search that matches more should be narrowed. */
export const MAX_USERS_PER_POOL = 10;
export const COGNITO_SERVICE = "cognito-idp";
export const cognitoTarget = (action: string) => `AWSCognitoIdentityProviderService.${action}`;

/** Pools named in `AWS_COGNITO_POOLS`, by id or by name; empty means every pool. */
export const cognitoPoolsOf = (env: Readonly<Record<string, string>>): ReadonlyArray<string> =>
  (env.AWS_COGNITO_POOLS ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");

export const pickPools = (
  pools: ReadonlyArray<CognitoPool>,
  wanted: ReadonlyArray<string>,
): ReadonlyArray<CognitoPool> =>
  wanted.length === 0
    ? pools
    : pools.filter((pool) => wanted.includes(pool.id) || wanted.includes(pool.name));

/**
 * The `ListUsers` filter for what was typed: a full email matches exactly, a user's sub matches
 * its sub, anything else matches emails that start with it. `undefined` when it can't be a filter.
 */
export const cognitoFilterFor = (query: string): string | undefined => {
  const text = query.trim();
  if (text === "" || text.length > 256 || /["\\\n\r]/.test(text)) return undefined;
  if (SUB_PATTERN.test(text)) return `sub = "${text.toLowerCase()}"`;
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(text)) return `email = "${text.toLowerCase()}"`;
  return `email ^= "${text.toLowerCase()}"`;
};

/** Arguments for one AWS CLI call that hands over the profile's current credentials. */
export const exportCredentialsArgs = (profile: string) => [
  "configure",
  "export-credentials",
  "--profile",
  profile,
  "--format",
  "process",
];

export const configuredRegionArgs = (profile: string) => [
  "configure",
  "get",
  "region",
  "--profile",
  profile,
];

export interface ExportedCredentials {
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly sessionToken: string | undefined;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const stringOr = <A>(value: unknown, fallback: A): string | A =>
  typeof value === "string" ? value : fallback;

/** The credentials `export-credentials --format process` printed. */
export const parseExportedCredentials = (stdout: string): ExportedCredentials | undefined => {
  const parsed = parseJson(stdout);
  if (!isRecord(parsed)) return undefined;
  const accessKeyId = stringOr(parsed.AccessKeyId, "");
  const secretAccessKey = stringOr(parsed.SecretAccessKey, "");
  if (accessKeyId === "" || secretAccessKey === "") return undefined;
  return {
    accessKeyId,
    secretAccessKey,
    sessionToken: stringOr(parsed.SessionToken, undefined),
  };
};

export const listUserPoolsBody = (nextToken: string | undefined) => ({
  MaxResults: 60,
  ...(nextToken === undefined ? {} : { NextToken: nextToken }),
});

export const listUsersBody = (poolId: string, filter: string) => ({
  UserPoolId: poolId,
  Filter: filter,
  Limit: MAX_USERS_PER_POOL,
});

export const listGroupsBody = (poolId: string, username: string) => ({
  UserPoolId: poolId,
  Username: username,
});

/** One page of `ListUserPools`; `undefined` when the answer is not what it should be. */
export const parseUserPoolsPage = (
  payload: unknown,
):
  | { readonly pools: ReadonlyArray<CognitoPool>; readonly nextToken: string | undefined }
  | undefined => {
  if (!isRecord(payload) || !Array.isArray(payload.UserPools)) return undefined;
  return {
    pools: payload.UserPools.filter(isRecord)
      .map((pool) => ({ id: stringOr(pool.Id, ""), name: stringOr(pool.Name, "") }))
      .filter((pool) => POOL_ID_PATTERN.test(pool.id)),
    nextToken: stringOr(payload.NextToken, undefined) || undefined,
  };
};

/** The API sends times as epoch seconds; the CLI as ISO text. Both become ISO text. */
const isoTime = (value: unknown): string | null => {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) {
    return DateTime.formatIso(DateTime.makeUnsafe(Math.round(value * 1000)));
  }
  return null;
};

/** Users from `ListUsers`, without groups yet. */
export const parseCognitoUsers = (
  payload: unknown,
): ReadonlyArray<Omit<WorkspaceCognitoUser, "groups">> | undefined => {
  if (!isRecord(payload) || !Array.isArray(payload.Users)) return undefined;
  return payload.Users.filter(isRecord).map((user) => {
    const attributes = new Map<string, string>();
    for (const attribute of Array.isArray(user.Attributes) ? user.Attributes : []) {
      if (isRecord(attribute) && typeof attribute.Name === "string") {
        attributes.set(attribute.Name, stringOr(attribute.Value, ""));
      }
    }
    return {
      username: stringOr(user.Username, ""),
      status: stringOr(user.UserStatus, "UNKNOWN"),
      enabled: user.Enabled !== false,
      email: attributes.get("email") ?? null,
      emailVerified: attributes.get("email_verified") === "true",
      name: attributes.get("name") ?? null,
      sub: attributes.get("sub") ?? null,
      created: isoTime(user.UserCreateDate),
      modified: isoTime(user.UserLastModifiedDate),
    };
  });
};

export const parseGroupNames = (payload: unknown): ReadonlyArray<string> => {
  if (!isRecord(payload) || !Array.isArray(payload.Groups)) return [];
  return payload.Groups.filter(isRecord)
    .map((group) => stringOr(group.GroupName, null))
    .filter((name): name is string => name !== null)
    .toSorted();
};
