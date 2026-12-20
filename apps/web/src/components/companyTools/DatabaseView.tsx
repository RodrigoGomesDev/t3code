import { failureReason } from "./failureReason";
import type {
  DatabaseQueryResult,
  DatabaseTable,
  EnvironmentId,
  ProjectId,
  WorkspaceDatabase,
  WorkspaceSavedQueryList,
} from "@t3tools/contracts";
import { part, plural, T, useGT, Var } from "gt-react";
import {
  BookmarkPlusIcon,
  DatabaseIcon,
  LayersIcon,
  LockIcon,
  PlayIcon,
  RefreshCwIcon,
  PenLineIcon,
  Trash2Icon,
  Undo2Icon,
  WrenchIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { cn } from "~/lib/utils";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import { insertTemplate, previewQuery } from "../database/databasePanel.logic";
import { DatabaseResult, DatabaseTableList } from "../database/DatabasePanel";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { ScrollArea } from "../ui/scroll-area";
import { Spinner } from "../ui/spinner";
import { SqlEditor } from "../database/SqlEditor";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import {
  newSavedQueryId,
  pushHistory,
  readHistory,
  saveQuery,
  sqlPreview,
  writeHistory,
} from "./companyTools.logic";
import { databaseResultPrompt } from "./askAi.logic";
import { AskAiButton } from "./AskAiButton";

type SidePane = "tables" | "saved" | "history";

interface AllEntry {
  readonly database: WorkspaceDatabase;
  readonly result: DatabaseQueryResult | null;
}

type Output =
  | { readonly kind: "single"; readonly result: DatabaseQueryResult | null }
  | { readonly kind: "all"; readonly entries: ReadonlyArray<AllEntry> };

export function DatabaseView(props: {
  environmentId: EnvironmentId;
  projectId: ProjectId;
  envName: string;
  readOnly: boolean;
  database: WorkspaceDatabase;
  /** Every database of the selected environment, for running one query on all of them. */
  databases: ReadonlyArray<WorkspaceDatabase>;
  /** SQL another view handed over, like a script from Access. */
  initialSql?: string | undefined;
  /** Tables above the editor instead of beside it, for a narrow side panel. */
  stacked?: boolean | undefined;
}) {
  const gt = useGT();
  const { environmentId, projectId } = props;
  const envName = props.envName;
  const databaseId = props.database.id;
  const ref = { projectId, environment: envName, databaseId };
  const historyKey = `${projectId}:${props.database.id}`;
  const readSchema = useAtomCommand(serverEnvironment.workspaceToolsSchema);
  const runQuery = useAtomCommand(serverEnvironment.workspaceToolsQuery);
  const suggestSqlCommand = useAtomCommand(serverEnvironment.workspaceToolsSuggestSql);
  const getSavedQueries = useAtomCommand(serverEnvironment.workspaceToolsGetSavedQueries);
  const saveSavedQueries = useAtomCommand(serverEnvironment.workspaceToolsSaveSavedQueries, {
    reportFailure: true,
  });
  const [pane, setPane] = useState<SidePane>("tables");
  const [tables, setTables] = useState<ReadonlyArray<DatabaseTable> | null>(null);
  const [schemaError, setSchemaError] = useState<string | null>(null);
  const [saved, setSaved] = useState<WorkspaceSavedQueryList>({ queries: [] });
  const [history, setHistory] = useState(() => readHistory(historyKey));
  const [savingName, setSavingName] = useState<string | null>(null);
  const [sql, setSql] = useState(props.initialSql ?? "select now();");
  const [allowWrites, setAllowWrites] = useState(false);
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState<Output>({ kind: "single", result: null });
  // The SQL that produced the shown result; the editor may have changed since.
  const [lastRunSql, setLastRunSql] = useState<string | null>(null);
  // Only the latest run may write its results; an older one finishing late is dropped.
  const runToken = useRef(0);
  const failedMessage = gt`The server could not run this query.`;
  // Writing SQL with the cheap text-generation model.
  const [aiRequest, setAiRequest] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  // The editor's SQL before the model replaced it, for Undo.
  const [sqlBeforeAi, setSqlBeforeAi] = useState<string | null>(null);
  const aiFailedMessage = gt`The model could not write the SQL.`;

  const suggest = async (request: string, error?: string) => {
    if (request.trim() === "" || aiBusy) return;
    setAiBusy(true);
    setAiError(null);
    const before = sql;
    const response = await suggestSqlCommand({
      environmentId,
      input: {
        ...ref,
        request,
        sql: error === undefined ? sql : (lastRunSql ?? sql),
        ...(error === undefined ? {} : { error }),
        readOnly: props.readOnly || !allowWrites,
      },
    });
    setAiBusy(false);
    if (response._tag !== "Success") {
      setAiError(aiFailedMessage);
      return;
    }
    if (response.value._tag === "Failed") {
      setAiError(response.value.message);
      return;
    }
    setSqlBeforeAi(before);
    setSql(response.value.sql);
    setAiRequest(null);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads the project's saved queries from the server.
  useEffect(() => {
    let cancelled = false;
    void getSavedQueries({ environmentId, input: { projectId } }).then((response) => {
      if (!cancelled && response._tag === "Success") setSaved(response.value);
    });
    return () => {
      cancelled = true;
    };
  }, [environmentId, projectId, getSavedQueries]);

  const unreachableMessage = gt`Could not reach this database.`;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- lists the database's tables as soon as it opens.
  useEffect(() => {
    let cancelled = false;
    void readSchema({
      environmentId,
      input: { projectId, environment: envName, databaseId },
    }).then((response) => {
      if (cancelled) return;
      if (response._tag !== "Success")
        setSchemaError(failureReason(response) ?? unreachableMessage);
      else if (response.value._tag === "Failed") setSchemaError(response.value.message);
      else setTables(response.value.tables);
    });
    return () => {
      cancelled = true;
    };
  }, [environmentId, projectId, envName, databaseId, readSchema, unreachableMessage]);

  const loadTables = async () => {
    setTables(null);
    setSchemaError(null);
    const response = await readSchema({ environmentId, input: ref });
    if (response._tag !== "Success") {
      setSchemaError(failureReason(response) ?? unreachableMessage);
      return;
    }
    if (response.value._tag === "Failed") setSchemaError(response.value.message);
    else setTables(response.value.tables);
  };

  const remember = (text: string) => {
    const next = pushHistory(history, text);
    setHistory(next);
    writeHistory(historyKey, next);
  };

  const run = async (text: string) => {
    if (text.trim() === "" || running) return;
    remember(text);
    const token = ++runToken.current;
    setRunning(true);
    setLastRunSql(text);
    setOutput({ kind: "single", result: null });
    const response = await runQuery({
      environmentId,
      input: { ...ref, sql: text, allowWrites: allowWrites && !props.readOnly },
    });
    if (token !== runToken.current) return;
    setRunning(false);
    setOutput({
      kind: "single",
      result:
        response._tag === "Success" ? response.value : { _tag: "Failed", message: failedMessage },
    });
  };

  const runOnAll = async (text: string) => {
    if (text.trim() === "" || running || props.databases.length === 0) return;
    remember(text);
    const token = ++runToken.current;
    setRunning(true);
    setOutput({
      kind: "all",
      entries: props.databases.map((database) => ({ database, result: null })),
    });
    await Promise.all(
      props.databases.map(async (database) => {
        const response = await runQuery({
          environmentId,
          // Always read-only: one query fanned out to every database must never write.
          input: {
            projectId,
            environment: props.envName,
            databaseId: database.id,
            sql: text,
            allowWrites: false,
          },
        });
        if (token !== runToken.current) return;
        const result: DatabaseQueryResult =
          response._tag === "Success" ? response.value : { _tag: "Failed", message: failedMessage };
        setOutput((current) =>
          current.kind === "all"
            ? {
                kind: "all",
                entries: current.entries.map((entry) =>
                  entry.database.id === database.id ? { database, result } : entry,
                ),
              }
            : current,
        );
      }),
    );
    if (token === runToken.current) setRunning(false);
  };

  const persistSaved = (next: WorkspaceSavedQueryList) => {
    setSaved(next);
    void saveSavedQueries({ environmentId, input: { projectId, list: next } });
  };

  const commitSave = () => {
    const name = savingName?.trim() ?? "";
    if (name === "" || sql.trim() === "") return;
    persistSaved(saveQuery(saved, { id: newSavedQueryId(Date.now()), name, sql }));
    setSavingName(null);
  };

  const startSave = () => {
    setSavingName(saved.queries.find((query) => query.sql === sql)?.name ?? "");
  };

  const shownResult = output.kind === "single" ? output.result : null;

  return (
    <div className={cn("flex min-h-0 flex-1", props.stacked ? "flex-col" : "max-md:flex-col")}>
      <div
        className={cn(
          "flex min-h-0 shrink-0 flex-col",
          props.stacked
            ? "max-h-[40%] border-b"
            : "max-md:max-h-[45%] max-md:border-b md:w-72 md:border-r",
        )}
      >
        <div className="flex items-center gap-1 border-b px-2 py-1.5">
          <ToggleGroup
            aria-label={gt`Side list`}
            value={[pane]}
            onValueChange={(next) => {
              const value = next[0];
              if (value === "tables" || value === "saved" || value === "history") setPane(value);
            }}
          >
            <Toggle value="tables">
              <T>Tables</T>
            </Toggle>
            <Toggle value="saved">
              <T>Saved</T>
            </Toggle>
            <Toggle value="history">
              <T>History</T>
            </Toggle>
          </ToggleGroup>
          {pane === "tables" ? (
            <Button
              size="icon-xs"
              variant="ghost-muted"
              className="ml-auto"
              aria-label={gt`Reload tables`}
              onClick={() => void loadTables()}
            >
              <RefreshCwIcon />
            </Button>
          ) : null}
        </div>
        {pane === "tables" ? (
          <DatabaseTableList
            tables={tables}
            error={schemaError}
            onLoad={() => void loadTables()}
            onOpen={(table) => {
              const text = previewQuery(table);
              setSql(text);
              void run(text);
            }}
            onInsert={(table) => setSql(insertTemplate(table))}
          />
        ) : pane === "saved" ? (
          <ScrollArea className="min-h-0 flex-1">
            {saved.queries.length === 0 ? (
              <p className="p-3 text-muted-foreground text-xs">
                <T>
                  No saved queries yet. Write one and press Save; it works on every database and
                  environment of this project.
                </T>
              </p>
            ) : (
              <ul className="flex flex-col p-1">
                {saved.queries.map((query) => (
                  <li key={query.id} className="group flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setSql(query.sql)}
                      className="flex min-w-0 flex-1 flex-col rounded-md px-2 py-1 text-left hover:bg-accent"
                    >
                      <span className="truncate text-sm">{query.name}</span>
                      <span className="truncate font-mono text-muted-foreground text-xs">
                        {sqlPreview(query.sql)}
                      </span>
                    </button>
                    <Button
                      size="icon-xs"
                      variant="ghost-destructive"
                      aria-label={gt`Delete saved query`}
                      onClick={() =>
                        persistSaved({
                          queries: saved.queries.filter((item) => item.id !== query.id),
                        })
                      }
                    >
                      <Trash2Icon />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </ScrollArea>
        ) : (
          <ScrollArea className="min-h-0 flex-1">
            {history.length === 0 ? (
              <p className="p-3 text-muted-foreground text-xs">
                <T>Queries you run on this database show up here.</T>
              </p>
            ) : (
              <ul className="flex flex-col p-1">
                {history.map((text) => (
                  <li key={text}>
                    <button
                      type="button"
                      onClick={() => setSql(text)}
                      className="line-clamp-3 w-full whitespace-pre-wrap break-all rounded-md px-2 py-1 text-left font-mono text-xs hover:bg-accent"
                    >
                      {text}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </ScrollArea>
        )}
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <form
          className="flex shrink-0 flex-col gap-1.5 border-b p-2"
          onSubmit={(event) => {
            event.preventDefault();
            void run(sql);
          }}
        >
          {aiRequest !== null ? (
            <div className="flex items-center gap-1.5">
              <Input
                size="sm"
                autoFocus
                value={aiRequest}
                disabled={aiBusy}
                placeholder={gt`Describe the query, e.g. active users created this week`}
                aria-label={gt`Describe the query`}
                onChange={(event) => setAiRequest(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void suggest(aiRequest);
                  } else if (event.key === "Escape") {
                    event.preventDefault();
                    setAiRequest(null);
                    setAiError(null);
                  }
                }}
              />
              <Button
                size="xs"
                disabled={aiBusy || aiRequest.trim() === ""}
                onClick={() => void suggest(aiRequest)}
              >
                {aiBusy ? <Spinner /> : <PenLineIcon />}
                <T>Write</T>
              </Button>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  setAiRequest(null);
                  setAiError(null);
                }}
              >
                <T>Cancel</T>
              </Button>
            </div>
          ) : null}
          {aiError !== null ? <p className="text-destructive text-xs">{aiError}</p> : null}
          <SqlEditor
            value={sql}
            onChange={(next) => {
              setSql(next);
              setSqlBeforeAi(null);
            }}
            tables={tables}
            onRun={() => void run(sql)}
          />
          <div className="flex flex-wrap items-center gap-2">
            {props.readOnly ? (
              <span className="flex items-center gap-1 text-muted-foreground text-xs">
                <LockIcon className="size-3" />
                <T>Read-only</T>
              </span>
            ) : (
              <ToggleGroup
                aria-label={gt`Write mode`}
                value={[allowWrites ? "write" : "read"]}
                onValueChange={(next) => setAllowWrites(next[0] === "write")}
              >
                <Toggle value="read">
                  <T>Read-only</T>
                </Toggle>
                <Toggle value="write">
                  <T>Allow writes</T>
                </Toggle>
              </ToggleGroup>
            )}
            <div className="ml-auto flex items-center gap-1.5">
              {sqlBeforeAi !== null ? (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    setSql(sqlBeforeAi);
                    setSqlBeforeAi(null);
                  }}
                >
                  <Undo2Icon />
                  <T>Undo</T>
                </Button>
              ) : null}
              {aiRequest === null ? (
                <Button
                  size="xs"
                  variant="ghost"
                  title={gt`Uses the text-generation model from Settings, with only the tables that matter`}
                  onClick={() => {
                    setAiRequest("");
                    setAiError(null);
                  }}
                >
                  <PenLineIcon />
                  <T>Write with AI</T>
                </Button>
              ) : null}
              {savingName !== null ? (
                <>
                  <Input
                    size="sm"
                    autoFocus
                    className="w-48"
                    value={savingName}
                    placeholder={gt`Query name`}
                    aria-label={gt`Query name`}
                    onChange={(event) => setSavingName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        commitSave();
                      } else if (event.key === "Escape") {
                        event.preventDefault();
                        setSavingName(null);
                      }
                    }}
                  />
                  <Button
                    size="xs"
                    disabled={savingName.trim() === "" || sql.trim() === ""}
                    onClick={commitSave}
                  >
                    <T>Save</T>
                  </Button>
                  <Button size="xs" variant="ghost" onClick={() => setSavingName(null)}>
                    <T>Cancel</T>
                  </Button>
                </>
              ) : (
                <Button size="xs" variant="ghost" disabled={sql.trim() === ""} onClick={startSave}>
                  <BookmarkPlusIcon />
                  <T>Save query</T>
                </Button>
              )}
              <Button
                size="xs"
                variant="outline"
                disabled={running || props.databases.length === 0}
                onClick={() => void runOnAll(sql)}
              >
                <LayersIcon />
                <T>Run on all databases</T>
              </Button>
              <Button size="xs" type="submit" disabled={running}>
                {running ? <Spinner /> : <PlayIcon />}
                <T>Run</T>
              </Button>
            </div>
          </div>
        </form>
        {output.kind === "single" ? (
          <>
            {shownResult !== null && lastRunSql !== null ? (
              <div className="flex shrink-0 justify-end gap-1.5 border-b px-2 py-1">
                {shownResult._tag === "Failed" ? (
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={aiBusy}
                    onClick={() => void suggest("Fix this query so it runs.", shownResult.message)}
                  >
                    {aiBusy ? <Spinner /> : <WrenchIcon />}
                    <T>Fix with AI</T>
                  </Button>
                ) : null}
                <AskAiButton
                  environmentId={environmentId}
                  projectId={projectId}
                  prompt={() =>
                    databaseResultPrompt({
                      envName: props.envName,
                      readOnly: props.readOnly,
                      databaseId: props.database.id,
                      databaseLabel: props.database.label,
                      sql: lastRunSql,
                      result: shownResult,
                    })
                  }
                >
                  <T>Ask AI about this result</T>
                </AskAiButton>
              </div>
            ) : null}
            <DatabaseResult
              result={output.result}
              running={running}
              exportName={`${props.database.label}-${props.envName}`}
            />
          </>
        ) : (
          <ScrollArea className="min-h-0 flex-1">
            <div className="flex flex-col">
              <p className="flex items-center gap-1 border-b px-3 py-1.5 text-muted-foreground text-xs">
                <LockIcon className="size-3" />
                <T>
                  Read-only on every database of <Var>{props.envName}</Var>.
                </T>
              </p>
              {output.entries.map((entry) => (
                <AllDatabasesEntry key={entry.database.id} entry={entry} envName={props.envName} />
              ))}
            </div>
          </ScrollArea>
        )}
      </div>
    </div>
  );
}

function RowSummary(props: { count: number; durationMs: number }) {
  const gt = useGT();
  const { count } = props;
  return (
    <>
      {gt`${plural({ count }, { one: part`${{ count }} row`, other: part`${{ count }} rows` })}`} ·{" "}
      {props.durationMs} ms
    </>
  );
}

function AllDatabasesEntry(props: { entry: AllEntry; envName: string }) {
  const { database, result } = props.entry;
  return (
    <section className="flex max-h-96 flex-col border-b">
      <div className="flex shrink-0 items-center gap-2 border-b bg-muted/40 px-3 py-1.5">
        <DatabaseIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate font-medium text-sm">{database.label}</span>
        <span className="ml-auto shrink-0 text-muted-foreground text-xs">
          {result === null ? (
            <Spinner />
          ) : result._tag === "Failed" ? (
            <span className="text-destructive-foreground">
              <T>Failed</T>
            </span>
          ) : (
            <RowSummary count={result.rowCount} durationMs={result.durationMs} />
          )}
        </span>
      </div>
      {result === null ? null : (
        <DatabaseResult
          result={result}
          running={false}
          exportName={`${database.label}-${props.envName}`}
        />
      )}
    </section>
  );
}
