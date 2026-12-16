import {
  type ProjectId,
  type WorkspaceCognitoUser,
  type WorkspaceCognitoUsersInput,
  type WorkspaceCognitoUsersResult,
  type WorkspaceLogGroupsInput,
  type WorkspaceLogGroupsResult,
  type WorkspaceLogsInput,
  type WorkspaceLogsResult,
  WorkspaceToolsError,
} from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import type * as Digest from "effect/crypto/Digest";
import type * as Mac from "effect/crypto/Mac";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type { HttpClient } from "effect/http";

import * as ProcessRunner from "../processRunner.ts";
import * as ProjectService from "../project/ProjectService.ts";
import {
  type AwsLogsSettings,
  awsErrorMessage,
  awsLogsSettingsOf,
  describeLogGroupsArgs,
  filterLogEventsArgs,
  isValidLogGroupName,
  parseFilterLogEvents,
  parseLogGroupNames,
} from "./cloudWatchLogs.logic.ts";
import { type AwsCredentials, callAwsJson } from "./awsSecretsManager.ts";
import {
  COGNITO_SERVICE,
  cognitoFilterFor,
  cognitoPoolsOf,
  cognitoTarget,
  configuredRegionArgs,
  exportCredentialsArgs,
  listGroupsBody,
  listUserPoolsBody,
  listUsersBody,
  parseCognitoUsers,
  parseExportedCredentials,
  parseGroupNames,
  parseUserPoolsPage,
  pickPools,
  type CognitoPool,
} from "./cognito.logic.ts";
import { parseDotenv } from "./parseDotenv.ts";
import { KOV_FOLDER } from "./WorkspaceToolsService.ts";

/**
 * Reads CloudWatch logs and looks up Cognito users with the AWS profile a project's `.kov/env`
 * file names: logs through the AWS CLI, Cognito through its API with the profile's credentials.
 * Read-only: it never changes anything in AWS.
 */
export class CloudWatchLogsService extends Context.Service<
  CloudWatchLogsService,
  {
    readonly logGroups: (
      input: WorkspaceLogGroupsInput,
    ) => Effect.Effect<WorkspaceLogGroupsResult, WorkspaceToolsError>;
    readonly logs: (
      input: WorkspaceLogsInput,
    ) => Effect.Effect<WorkspaceLogsResult, WorkspaceToolsError>;
    readonly cognitoUsers: (
      input: WorkspaceCognitoUsersInput,
    ) => Effect.Effect<WorkspaceCognitoUsersResult, WorkspaceToolsError>;
  }
>()("t3/workspaceTools/CloudWatchLogsService") {}

const ENVIRONMENT_NAME = /^[\w.-]+$/;
const UNREADABLE = "Could not read the AWS CLI's answer.";

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const projects = yield* ProjectService.ProjectService;
  const runner = yield* ProcessRunner.ProcessRunner;
  const context = yield* Effect.context<Digest.Digest | Mac.Mac | HttpClient.HttpClient>();

  const fail = (message: string) => new WorkspaceToolsError({ message });

  const settingsFor = Effect.fn("CloudWatchLogs.settingsFor")(function* (
    projectId: ProjectId,
    environment: string,
  ) {
    if (!ENVIRONMENT_NAME.test(environment)) return yield* fail("Unknown environment.");
    const project = yield* projects
      .getShell(projectId)
      .pipe(Effect.mapError(() => fail("Could not read the project.")));
    if (Option.isNone(project)) return yield* fail("Project not found.");
    const file = path.join(project.value.workspaceRoot, KOV_FOLDER, "env", `${environment}.env`);
    const text = yield* fs.readFileString(file).pipe(Effect.option);
    const env = Option.isSome(text) ? parseDotenv(text.value) : {};
    const settings = awsLogsSettingsOf(env);
    if (settings === undefined) {
      return yield* fail(`No AWS_PROFILE in ${KOV_FOLDER}/env/${environment}.env.`);
    }
    return { ...settings, cognitoPools: cognitoPoolsOf(env) };
  });

  /** Runs `aws` with the given arguments; stdout on success, the CLI's error otherwise. */
  const aws = (settings: AwsLogsSettings, args: ReadonlyArray<string>) =>
    runner
      .run({
        command: "aws",
        args,
        timeout: "60 seconds",
        maxOutputBytes: 32 * 1024 * 1024,
        env: { ...process.env, AWS_PAGER: "" },
      })
      .pipe(
        Effect.map((output) =>
          output.code === 0
            ? ({ ok: true, stdout: output.stdout } as const)
            : ({ ok: false, message: awsErrorMessage(output.stderr, settings.profile) } as const),
        ),
        Effect.catch((error) =>
          Effect.succeed({
            ok: false,
            message:
              error._tag === "ProcessSpawnError"
                ? "The AWS CLI (aws) is not installed on this computer."
                : error._tag === "ProcessTimeoutError"
                  ? "AWS took more than a minute to answer."
                  : "The AWS CLI failed.",
          } as const),
        ),
      );

  const logGroups = Effect.fn("CloudWatchLogs.logGroups")(function* (
    input: WorkspaceLogGroupsInput,
  ) {
    const settings = yield* settingsFor(input.projectId, input.environment);
    if (settings.groups.length > 0) {
      return { _tag: "Groups", groups: settings.groups } satisfies WorkspaceLogGroupsResult;
    }
    const result = yield* aws(settings, describeLogGroupsArgs(settings));
    if (!result.ok) {
      return { _tag: "Failed", message: result.message } satisfies WorkspaceLogGroupsResult;
    }
    const groups = parseLogGroupNames(result.stdout);
    return groups === undefined
      ? ({ _tag: "Failed", message: UNREADABLE } satisfies WorkspaceLogGroupsResult)
      : ({ _tag: "Groups", groups } satisfies WorkspaceLogGroupsResult);
  });

  const logs = Effect.fn("CloudWatchLogs.logs")(function* (input: WorkspaceLogsInput) {
    const settings = yield* settingsFor(input.projectId, input.environment);
    if (!isValidLogGroupName(input.logGroup)) return yield* fail("Invalid log group name.");
    if (settings.groups.length > 0 && !settings.groups.includes(input.logGroup)) {
      return yield* fail("This log group is not in AWS_LOG_GROUPS.");
    }
    const now = yield* Clock.currentTimeMillis;
    const result = yield* aws(settings, filterLogEventsArgs(settings, input, now));
    if (!result.ok) {
      return { _tag: "Failed", message: result.message } satisfies WorkspaceLogsResult;
    }
    const parsed = parseFilterLogEvents(result.stdout);
    return parsed === undefined
      ? ({ _tag: "Failed", message: UNREADABLE } satisfies WorkspaceLogsResult)
      : ({ _tag: "Events", ...parsed } satisfies WorkspaceLogsResult);
  });

  /** The profile's current credentials, from one AWS CLI call; they stay in memory only. */
  const credentialsFor = Effect.fn("CloudWatchLogs.credentialsFor")(function* (
    settings: AwsLogsSettings,
  ) {
    const exported = yield* aws(settings, exportCredentialsArgs(settings.profile));
    if (!exported.ok) return { ok: false, message: exported.message } as const;
    const keys = parseExportedCredentials(exported.stdout);
    if (keys === undefined) return { ok: false, message: UNREADABLE } as const;
    let region = settings.region;
    if (region === undefined) {
      const configured = yield* aws(settings, configuredRegionArgs(settings.profile));
      region = configured.ok ? configured.stdout.trim() || undefined : undefined;
    }
    if (region === undefined) {
      return { ok: false, message: "Set AWS_REGION in the environment's .kov/env file." } as const;
    }
    const credentials: AwsCredentials = { ...keys, region };
    return { ok: true, credentials } as const;
  }, Effect.withTracerEnabled(false));

  /** One Cognito API call; AWS's message on failure. */
  const cognito = (credentials: AwsCredentials, action: string, body: unknown) =>
    callAwsJson(credentials, {
      service: COGNITO_SERVICE,
      target: cognitoTarget(action),
      body,
    }).pipe(
      Effect.timeout("20 seconds"),
      Effect.map((payload) => ({ ok: true, payload }) as const),
      Effect.catch((error) =>
        Effect.succeed({
          ok: false,
          message:
            error._tag === "AwsSecretError"
              ? error.message
              : error._tag === "TimeoutError"
                ? "AWS took too long to answer."
                : "Could not reach AWS.",
        } as const),
      ),
      Effect.provide(context),
    );

  const cognitoUsers = Effect.fn("CloudWatchLogs.cognitoUsers")(function* (
    input: WorkspaceCognitoUsersInput,
  ) {
    const settings = yield* settingsFor(input.projectId, input.environment);
    const filter = cognitoFilterFor(input.query);
    if (filter === undefined) {
      return {
        _tag: "Failed",
        message: "Type an email, the start of one, or a user's sub.",
      } satisfies WorkspaceCognitoUsersResult;
    }
    const signedIn = yield* credentialsFor(settings);
    if (!signedIn.ok) {
      return { _tag: "Failed", message: signedIn.message } satisfies WorkspaceCognitoUsersResult;
    }
    const { credentials } = signedIn;
    const allPools: Array<CognitoPool> = [];
    let nextToken: string | undefined;
    for (let page = 0; page < 10; page++) {
      const listed = yield* cognito(credentials, "ListUserPools", listUserPoolsBody(nextToken));
      if (!listed.ok) {
        return { _tag: "Failed", message: listed.message } satisfies WorkspaceCognitoUsersResult;
      }
      const parsed = parseUserPoolsPage(listed.payload);
      if (parsed === undefined) {
        return { _tag: "Failed", message: UNREADABLE } satisfies WorkspaceCognitoUsersResult;
      }
      allPools.push(...parsed.pools);
      nextToken = parsed.nextToken;
      if (nextToken === undefined) break;
    }
    const pools = pickPools(
      allPools.toSorted((a, b) => a.name.localeCompare(b.name)),
      settings.cognitoPools,
    );
    if (pools.length === 0) {
      return {
        _tag: "Failed",
        message:
          settings.cognitoPools.length > 0
            ? "None of the pools in AWS_COGNITO_POOLS exists for this profile."
            : "No Cognito user pool found for this profile.",
      } satisfies WorkspaceCognitoUsersResult;
    }
    const searched = yield* Effect.forEach(
      pools,
      (pool) =>
        Effect.gen(function* () {
          const result = yield* cognito(credentials, "ListUsers", listUsersBody(pool.id, filter));
          if (!result.ok) return { pool, failure: result.message } as const;
          const found = parseCognitoUsers(result.payload);
          if (found === undefined) return { pool, failure: UNREADABLE } as const;
          const users = yield* Effect.forEach(
            found,
            (user) =>
              cognito(
                credentials,
                "AdminListGroupsForUser",
                listGroupsBody(pool.id, user.username),
              ).pipe(
                Effect.map((groups): WorkspaceCognitoUser => ({
                  ...user,
                  groups: groups.ok ? parseGroupNames(groups.payload) : [],
                })),
              ),
            { concurrency: 4 },
          );
          return { pool, users } as const;
        }),
      // Cognito allows over a hundred user reads a second per account.
      { concurrency: 16 },
    );
    const failures = searched.flatMap((item) =>
      "failure" in item ? [{ poolName: item.pool.name, message: item.failure }] : [],
    );
    // Every pool failing the same way is one problem, like missing permissions.
    const firstFailure = failures[0];
    if (firstFailure !== undefined && failures.length === pools.length) {
      return {
        _tag: "Failed",
        message: firstFailure.message,
      } satisfies WorkspaceCognitoUsersResult;
    }
    return {
      _tag: "Users",
      matches: searched.flatMap((item) =>
        "users" in item && item.users.length > 0
          ? [{ poolId: item.pool.id, poolName: item.pool.name, users: item.users }]
          : [],
      ),
      searchedPools: pools.length,
      failures,
      profile: settings.profile,
      region: credentials.region,
    } satisfies WorkspaceCognitoUsersResult;
  });

  return CloudWatchLogsService.of({ logGroups, logs, cognitoUsers });
});

export const layer = Layer.effect(CloudWatchLogsService, make);
