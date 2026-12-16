// Drafts for "Ask AI" buttons. They are sent to an agent, so they stay English (see 14_i18n.md).
import type {
  DatabaseQueryResult,
  HttpClientMethod,
  HttpClientSendResult,
} from "@t3tools/contracts";

export const ASK_AI_TABLE_ROWS = 20;
export const ASK_AI_BODY_CHARS = 4000;
const CELL_CHARS = 120;

type Cell = string | null;

const tableCell = (value: Cell) => {
  if (value === null) return "NULL";
  const flat = value.replace(/\r?\n/g, " ").replaceAll("|", "\\|");
  return flat.length > CELL_CHARS ? `${flat.slice(0, CELL_CHARS)}…` : flat;
};

/** A Markdown table of at most `limit` rows. */
export const markdownTable = (
  columns: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<Cell>>,
  limit = ASK_AI_TABLE_ROWS,
) => {
  if (columns.length === 0) return "";
  const line = (cells: ReadonlyArray<Cell>) => `| ${cells.map(tableCell).join(" | ")} |`;
  return [
    line(columns),
    `|${columns.map(() => " --- ").join("|")}|`,
    ...rows.slice(0, limit).map((row) => line(columns.map((_, index) => row[index] ?? null))),
  ].join("\n");
};

const fence = (language: string, text: string) => {
  const ticks = text.includes("```") ? "````" : "```";
  return `${ticks}${language}\n${text}\n${ticks}`;
};

const readOnlyNote = (readOnly: boolean) =>
  readOnly ? " This environment is production: it is read-only, so only run read queries." : "";

export const databaseResultPrompt = (input: {
  readonly envName: string;
  readonly readOnly: boolean;
  readonly databaseId: string;
  readonly databaseLabel: string;
  readonly sql: string;
  readonly result: DatabaseQueryResult;
}) => {
  const { result } = input;
  const outcome =
    result._tag === "Failed"
      ? `It failed:\n\n${fence("", result.message)}`
      : result.columns.length === 0
        ? `It returned no rows (${result.rowCount} affected).`
        : [
            `It returned ${result.rowCount} ${result.rowCount === 1 ? "row" : "rows"}${result.truncated ? " (the result was cut off)" : ""}.` +
              (result.rows.length > ASK_AI_TABLE_ROWS ? ` The first ${ASK_AI_TABLE_ROWS}:` : ""),
            "",
            markdownTable(result.columns, result.rows),
          ].join("\n");
  return [
    `I ran this query on the database "${input.databaseLabel}" (id \`${input.databaseId}\`) in the \`${input.envName}\` environment, from Kov's Tools page:`,
    "",
    fence("sql", input.sql.trim()),
    "",
    outcome,
    "",
    `You can look further with \`kov_db_schema\` and \`kov_db_query\` (environment \`${input.envName}\`, databaseId \`${input.databaseId}\`).${readOnlyNote(input.readOnly)}`,
    "",
    "",
  ].join("\n");
};

export const httpResponsePrompt = (input: {
  readonly envName: string;
  readonly repo: string;
  readonly baseUrl: string;
  readonly method: HttpClientMethod;
  readonly path: string;
  readonly requestBody: string;
  readonly sentToken: boolean;
  readonly result: HttpClientSendResult;
}) => {
  const { result } = input;
  const request = [
    `${input.method} ${input.path}`,
    `Base URL: ${input.baseUrl.replace(/\/+$/, "")}`,
    ...(input.sentToken ? ["Sent with a Bearer token (not included here)."] : []),
  ];
  const body = input.requestBody.trim();
  const outcome =
    result._tag === "Failed"
      ? [`The request failed${result.timedOut ? " (timed out)" : ""}: ${result.message}`]
      : [
          `Status: ${result.status} (${result.durationMs} ms)`,
          "",
          result.body.length > ASK_AI_BODY_CHARS || result.bodyTruncated
            ? `Response body (first ${Math.min(ASK_AI_BODY_CHARS, result.body.length)} characters of ${result.bodyBytes} bytes):`
            : "Response body:",
          "",
          fence("", result.body.slice(0, ASK_AI_BODY_CHARS)),
        ];
  return [
    `I called the \`${input.repo}\` API in the \`${input.envName}\` environment, from Kov's Tools page:`,
    "",
    ...request,
    ...(body === "" ? [] : ["", "Request body:", "", fence("", body.slice(0, ASK_AI_BODY_CHARS))]),
    "",
    ...outcome,
    "",
    "You can call this API again with `kov_http_request`; `kov_workspace_discover` lists the project's APIs.",
    "",
    "",
  ].join("\n");
};

export interface AccessSectionSummary {
  readonly title: string;
  readonly result: DatabaseQueryResult | null;
}

export const userAccessPrompt = (input: {
  readonly envName: string;
  readonly readOnly: boolean;
  readonly databaseId: string;
  readonly databaseLabel: string;
  readonly usersTable: string;
  readonly identity: ReadonlyArray<readonly [column: string, value: Cell]>;
  readonly sections: ReadonlyArray<AccessSectionSummary>;
}) => {
  const sections = input.sections.flatMap((section) => {
    const { result } = section;
    if (result === null) return [`- ${section.title}: still loading`];
    if (result._tag === "Failed") return [`- ${section.title}: failed (${result.message})`];
    if (result.rowCount === 0) return [`- ${section.title}: no rows`];
    return [
      `- ${section.title}: ${result.rowCount} ${result.rowCount === 1 ? "row" : "rows"}`,
      "",
      markdownTable(result.columns, result.rows),
      "",
    ];
  });
  return [
    `I'm looking at a user's access in the database "${input.databaseLabel}" (id \`${input.databaseId}\`) in the \`${input.envName}\` environment, from Kov's Tools page.`,
    "",
    `User (\`${input.usersTable}\`):`,
    ...input.identity.map(([column, value]) => `- ${column}: ${tableCell(value)}`),
    "",
    "Access:",
    ...(sections.length === 0
      ? ["- No table that grants access points at this users table."]
      : sections),
    "",
    `You can look further with \`kov_db_schema\` and \`kov_db_query\` (environment \`${input.envName}\`, databaseId \`${input.databaseId}\`).${readOnlyNote(input.readOnly)}`,
    "",
    "",
  ].join("\n");
};

export const ASK_AI_TYPES_CHARS = 12_000;

export const apiClientPrompt = (input: {
  readonly repo: string;
  readonly routes: ReadonlyArray<string>;
  readonly typeScript: string;
}) => {
  const types =
    input.typeScript.length > ASK_AI_TYPES_CHARS
      ? `${input.typeScript.slice(0, ASK_AI_TYPES_CHARS)}\n// … cut off; read the full contract with kov_http_request on the API's OpenAPI document.`
      : input.typeScript;
  return [
    `Write a typed frontend client for these routes of the \`${input.repo}\` API, using the types below from its OpenAPI contract (exported from Kov's Tools page):`,
    "",
    ...input.routes.map((route) => `- \`${route}\``),
    "",
    fence("ts", types.trimEnd()),
    "",
    "Ask me which frontend repo, HTTP library and folder to use if it is not clear from the project.",
    "",
    "",
  ].join("\n");
};

/** Draft that starts a specialist agent from its briefing file in the project. */
export const agentStartPrompt = (agent: { readonly name: string; readonly path: string }) =>
  [
    `Read \`${agent.path}\` in full and act as the "${agent.name}" agent it describes from now on.`,
    "Follow the project's CLAUDE.md as well.",
    "Then reply with a three-line summary of your role and wait for my request.",
  ].join(" ");

/** How many log lines a draft carries; the agent can read more itself. */
export const ASK_AI_LOG_EVENTS = 80;

export const logsPrompt = (input: {
  readonly envName: string;
  readonly logGroup: string;
  readonly filterPattern: string;
  readonly minutes: number;
  readonly events: ReadonlyArray<{ readonly timestamp: number; readonly message: string }>;
}) => {
  const shown = input.events.slice(0, ASK_AI_LOG_EVENTS);
  const lines = shown
    .toReversed()
    .map((event) => `${new Date(event.timestamp).toISOString()} ${event.message}`)
    .join("\n");
  const pattern = input.filterPattern.trim();
  return [
    `I read CloudWatch logs of \`${input.logGroup}\` in the \`${input.envName}\` environment, from Kov's Tools page (last ${input.minutes} minutes${pattern === "" ? "" : `, filter pattern \`${pattern}\``}).`,
    "",
    shown.length < input.events.length
      ? `The ${shown.length} most recent of ${input.events.length} events, oldest first:`
      : `${shown.length} events, oldest first:`,
    "",
    fence("", lines.slice(-ASK_AI_BODY_CHARS * 2)),
    "",
    "Help me find what went wrong. The project's code and databases may help (`kov_workspace_discover`, `kov_db_query`).",
    "",
    "",
  ].join("\n");
};
