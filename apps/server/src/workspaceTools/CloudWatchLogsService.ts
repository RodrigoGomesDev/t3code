import {
  type ProjectId,
  type WorkspaceLogGroupsInput,
  type WorkspaceLogGroupsResult,
  type WorkspaceLogsInput,
  type WorkspaceLogsResult,
  WorkspaceToolsError,
} from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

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
import { parseDotenv } from "./parseDotenv.ts";
import { KOV_FOLDER } from "./WorkspaceToolsService.ts";

/** Reads CloudWatch logs with the AWS CLI and the profile a project's `.kov/env` file names. */
export class CloudWatchLogsService extends Context.Service<
  CloudWatchLogsService,
  {
    readonly logGroups: (
      input: WorkspaceLogGroupsInput,
    ) => Effect.Effect<WorkspaceLogGroupsResult, WorkspaceToolsError>;
    readonly logs: (
      input: WorkspaceLogsInput,
    ) => Effect.Effect<WorkspaceLogsResult, WorkspaceToolsError>;
  }
>()("t3/workspaceTools/CloudWatchLogsService") {}

const ENVIRONMENT_NAME = /^[\w.-]+$/;
const UNREADABLE = "Could not read the AWS CLI's answer.";

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const projects = yield* ProjectService.ProjectService;
  const runner = yield* ProcessRunner.ProcessRunner;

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
    const settings = Option.isSome(text) ? awsLogsSettingsOf(parseDotenv(text.value)) : undefined;
    if (settings === undefined) {
      return yield* fail(`No AWS_PROFILE in ${KOV_FOLDER}/env/${environment}.env.`);
    }
    return settings;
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

  return CloudWatchLogsService.of({ logGroups, logs });
});

export const layer = Layer.effect(CloudWatchLogsService, make);
