import {
  type WorkspaceSqlSuggestInput,
  type WorkspaceSqlSuggestResult,
  WorkspaceToolsError,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Schema from "effect/Schema";

import * as ServerSettings from "../serverSettings.ts";
import * as TextGeneration from "../textGeneration/TextGeneration.ts";
import {
  buildSqlPrompt,
  buildTablePickPrompt,
  cleanSqlReply,
  parseTablePick,
  relevantTables,
} from "./sqlAssist.logic.ts";
import * as WorkspaceToolsService from "./WorkspaceToolsService.ts";

const isWorkspaceToolsError = Schema.is(WorkspaceToolsError);

/**
 * Writes or fixes SQL with the environment's text-generation model (the cheap one that names
 * threads), sending table names and the columns of only the tables that matter.
 */
export const suggestSql = Effect.fn("WorkspaceTools.suggestSql")(
  function* (input: WorkspaceSqlSuggestInput) {
    const workspace = yield* WorkspaceToolsService.WorkspaceToolsService;
    const textGeneration = yield* TextGeneration.TextGeneration;
    const settings = yield* ServerSettings.ServerSettingsService;
    const fileSystem = yield* FileSystem.FileSystem;

    const schema = yield* workspace.schema(input);
    if (schema._tag === "Failed") {
      return { _tag: "Failed", message: schema.message } satisfies WorkspaceSqlSuggestResult;
    }
    const { textGenerationModelSelection: modelSelection } = yield* settings.getSettings;
    // Providers run in a working directory; this must not read a checkout.
    const cwd = yield* fileSystem.makeTempDirectoryScoped({ prefix: "kov-sql-" });
    const ask = (prompt: string) =>
      textGeneration
        .generateTranscriptionPostProcessing({ cwd, prompt, modelSelection })
        .pipe(Effect.map((reply) => reply.transcription));

    let detailed = relevantTables(schema.tables, input);
    if (detailed.length === 0 && schema.tables.length > 0) {
      detailed = parseTablePick(
        yield* ask(buildTablePickPrompt(schema.tables, input.request)),
        schema.tables,
      );
    }
    const reply = yield* ask(buildSqlPrompt({ ...input, tables: schema.tables, detailed }));
    const sql = cleanSqlReply(reply);
    return sql === ""
      ? ({
          _tag: "Failed",
          message: "The model returned no SQL.",
        } satisfies WorkspaceSqlSuggestResult)
      : ({ _tag: "Sql", sql } satisfies WorkspaceSqlSuggestResult);
  },
  Effect.scoped,
  // Model and settings failures are answers the panel shows; workspace errors stay errors.
  Effect.catchIf(
    (cause) => !isWorkspaceToolsError(cause),
    (cause) =>
      Effect.succeed({
        _tag: "Failed",
        message:
          typeof cause === "object" &&
          cause !== null &&
          "detail" in cause &&
          typeof cause.detail === "string"
            ? cause.detail
            : "The text-generation model could not write the SQL.",
      } satisfies WorkspaceSqlSuggestResult),
  ),
);
