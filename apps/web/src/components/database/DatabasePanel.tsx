import type {
  DatabaseConnection,
  DatabaseConnectionList,
  DatabaseQueryResult,
  DatabaseTable,
  ProjectId,
  ScopedThreadRef,
} from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { T, useGT } from "gt-react";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  RefreshCwIcon,
  TableIcon,
  Trash2Icon,
} from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "~/lib/utils";
import { useQuietThreadShell } from "~/state/entities";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { ScrollArea } from "../ui/scroll-area";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";
import { newConnectionId, previewQuery, upsertConnection } from "./databasePanel.logic";
import { DatabaseResultExport } from "./DatabaseResultExport";

type Draft = Omit<DatabaseConnection, "id"> & { readonly id: string | null };

const blankDraft = (): Draft => ({ id: null, name: "", url: "", allowWrites: false });

export default function DatabasePanel(props: {
  threadRef: ScopedThreadRef;
  /** The project of a new thread, which has no server thread to read it from yet. */
  projectId?: ProjectId | null | undefined;
}) {
  const gt = useGT();
  const { environmentId } = props.threadRef;
  const shellProjectId = useQuietThreadShell(props.threadRef)?.projectId ?? null;
  const projectId = shellProjectId ?? props.projectId ?? null;
  const canUse = useAtomValue(serverEnvironment.databaseQuery.permissionAtom(environmentId));
  const getConnections = useAtomCommand(serverEnvironment.databaseGetConnections);
  const saveConnections = useAtomCommand(serverEnvironment.databaseSaveConnections, {
    reportFailure: true,
  });
  const runQuery = useAtomCommand(serverEnvironment.databaseQuery);
  const readSchema = useAtomCommand(serverEnvironment.databaseSchema);

  const [list, setList] = useState<DatabaseConnectionList>({ connections: [] });
  const [activeId, setActiveId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [tables, setTables] = useState<ReadonlyArray<DatabaseTable> | null>(null);
  const [schemaError, setSchemaError] = useState<string | null>(null);
  const [showTables, setShowTables] = useState(true);
  const [sql, setSql] = useState("select now();");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<DatabaseQueryResult | null>(null);

  const active = list.connections.find((connection) => connection.id === activeId) ?? null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads the project's saved connections from the server.
  useEffect(() => {
    if (projectId === null || !canUse) return;
    let cancelled = false;
    void getConnections({ environmentId, input: { projectId } }).then((response) => {
      if (cancelled || response._tag !== "Success") return;
      setList(response.value);
      setActiveId(response.value.connections[0]?.id ?? null);
      if (response.value.connections.length === 0) setEditing(blankDraft());
    });
    return () => {
      cancelled = true;
    };
  }, [environmentId, projectId, canUse, getConnections]);

  if (!canUse) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center text-muted-foreground text-sm">
        <T>You need permission to operate terminals on this environment to query databases.</T>
      </div>
    );
  }

  const persist = (next: DatabaseConnectionList) => {
    setList(next);
    if (projectId === null) return;
    void saveConnections({ environmentId, input: { projectId, list: next } });
  };

  const loadTables = async (connection: DatabaseConnection) => {
    setTables(null);
    setSchemaError(null);
    const response = await readSchema({ environmentId, input: { url: connection.url } });
    if (response._tag !== "Success") {
      setSchemaError(gt`The server could not read this database's tables.`);
      return;
    }
    if (response.value._tag === "Failed") setSchemaError(response.value.message);
    else setTables(response.value.tables);
  };

  const selectConnection = (id: string) => {
    setActiveId(id);
    setResult(null);
    setTables(null);
    setSchemaError(null);
  };

  const saveDraft = () => {
    if (editing === null || editing.url.trim() === "") return;
    const connection: DatabaseConnection = {
      ...editing,
      id: editing.id ?? newConnectionId(Date.now()),
      name: editing.name.trim() === "" ? gt`Database` : editing.name.trim(),
      url: editing.url.trim(),
    };
    persist(upsertConnection(list, connection));
    setEditing(null);
    selectConnection(connection.id);
  };

  const deleteConnection = (id: string) => {
    const next = { connections: list.connections.filter((connection) => connection.id !== id) };
    persist(next);
    selectConnection(next.connections[0]?.id ?? "");
    if (next.connections.length === 0) setEditing(blankDraft());
  };

  const run = async (text: string) => {
    if (active === null || text.trim() === "" || running) return;
    setRunning(true);
    const response = await runQuery({
      environmentId,
      input: { url: active.url, sql: text, allowWrites: active.allowWrites },
    });
    setRunning(false);
    setResult(
      response._tag === "Success"
        ? response.value
        : { _tag: "Failed", message: gt`The server could not run this query.` },
    );
  };

  const openTable = (table: DatabaseTable) => {
    const text = previewQuery(table);
    setSql(text);
    void run(text);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1.5 border-b p-2">
        {list.connections.length > 0 ? (
          <Select
            value={activeId ?? ""}
            onValueChange={(id) => {
              if (id !== null) selectConnection(id);
            }}
          >
            <SelectTrigger size="sm" className="min-w-0 flex-1" aria-label={gt`Connection`}>
              <SelectValue>
                {(id: string) =>
                  list.connections.find((connection) => connection.id === id)?.name ?? ""
                }
              </SelectValue>
            </SelectTrigger>
            <SelectPopup>
              {list.connections.map((connection) => (
                <SelectItem key={connection.id} value={connection.id}>
                  {connection.name}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        ) : (
          <span className="flex-1 text-muted-foreground text-sm">
            <T>No connections yet</T>
          </span>
        )}
        {active !== null ? (
          <>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={gt`Edit connection`}
              onClick={() => setEditing(active)}
            >
              <PencilIcon />
            </Button>
            <Button
              size="icon-xs"
              variant="ghost-destructive"
              aria-label={gt`Delete connection`}
              onClick={() => deleteConnection(active.id)}
            >
              <Trash2Icon />
            </Button>
          </>
        ) : null}
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={gt`New connection`}
          onClick={() => setEditing(blankDraft())}
        >
          <PlusIcon />
        </Button>
      </div>

      {editing !== null ? (
        <form
          className="flex shrink-0 flex-col gap-2 border-b p-2"
          onSubmit={(event) => {
            event.preventDefault();
            saveDraft();
          }}
        >
          <Input
            size="sm"
            value={editing.name}
            placeholder={gt`Connection name`}
            aria-label={gt`Connection name`}
            onChange={(event) => setEditing({ ...editing, name: event.target.value })}
          />
          <Input
            size="sm"
            type="password"
            value={editing.url}
            placeholder="postgres://user:password@localhost:5432/app"
            aria-label={gt`Connection URL`}
            onChange={(event) => setEditing({ ...editing, url: event.target.value })}
          />
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={editing.allowWrites}
              onCheckedChange={(allowWrites) => setEditing({ ...editing, allowWrites })}
            />
            <T>Allow writes (otherwise queries run read-only)</T>
          </label>
          <div className="flex justify-end gap-1.5">
            {list.connections.length > 0 ? (
              <Button size="xs" variant="ghost" onClick={() => setEditing(null)}>
                <T>Cancel</T>
              </Button>
            ) : null}
            <Button size="xs" type="submit" disabled={editing.url.trim() === ""}>
              <T>Save connection</T>
            </Button>
          </div>
        </form>
      ) : null}

      {active !== null && editing === null ? (
        <>
          <div className="shrink-0 border-b">
            <div className="flex items-center gap-1 px-2 py-1">
              <Button
                size="xs"
                variant="ghost-muted"
                onClick={() => {
                  setShowTables(!showTables);
                  if (!showTables && tables === null) void loadTables(active);
                }}
              >
                {showTables ? <ChevronDownIcon /> : <ChevronRightIcon />}
                <T>Tables</T>
              </Button>
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Reload tables`}
                className="ml-auto"
                onClick={() => void loadTables(active)}
              >
                <RefreshCwIcon />
              </Button>
            </div>
            {showTables ? (
              <DatabaseTableList
                tables={tables}
                error={schemaError}
                onLoad={() => void loadTables(active)}
                onOpen={openTable}
              />
            ) : null}
          </div>

          <form
            className="flex shrink-0 flex-col gap-1.5 border-b p-2"
            onSubmit={(event) => {
              event.preventDefault();
              void run(sql);
            }}
          >
            <Textarea
              size="sm"
              rows={5}
              value={sql}
              aria-label={gt`SQL query`}
              onChange={(event) => setSql(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault();
                  void run(sql);
                }
              }}
            />
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground text-xs">
                {active.allowWrites ? <T>Writes allowed</T> : <T>Read-only</T>}
              </span>
              <Button size="xs" type="submit" className="ml-auto" disabled={running}>
                {running ? <Spinner /> : <PlayIcon />}
                <T>Run</T>
              </Button>
            </div>
          </form>

          <DatabaseResult result={result} running={running} exportName={active.name} />
        </>
      ) : null}
    </div>
  );
}

export function DatabaseTableList(props: {
  tables: ReadonlyArray<DatabaseTable> | null;
  error: string | null;
  onLoad: () => void;
  onOpen: (table: DatabaseTable) => void;
  /** Puts an INSERT template for the table in the editor, without running it. */
  onInsert?: (table: DatabaseTable) => void;
}) {
  const gt = useGT();
  if (props.error !== null) {
    return <p className="px-3 pb-2 text-destructive-foreground text-xs">{props.error}</p>;
  }
  if (props.tables === null) {
    return (
      <div className="px-2 pb-2">
        <Button size="xs" variant="outline" onClick={props.onLoad}>
          <T>Load tables</T>
        </Button>
      </div>
    );
  }
  return (
    <ScrollArea className="max-h-44">
      <ul className="flex flex-col px-1 pb-1">
        {props.tables.map((table) => (
          <li key={`${table.schema}.${table.name}`} className="flex items-center">
            <button
              type="button"
              onClick={() => props.onOpen(table)}
              className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-accent"
            >
              <TableIcon className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">
                {table.schema === "public" ? table.name : `${table.schema}.${table.name}`}
              </span>
              <span className="ml-auto shrink-0 text-muted-foreground text-xs">
                {table.columns.length}
              </span>
            </button>
            {props.onInsert !== undefined ? (
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Insert template`}
                onClick={() => props.onInsert?.(table)}
              >
                <PlusIcon />
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </ScrollArea>
  );
}

export function DatabaseResult(props: {
  result: DatabaseQueryResult | null;
  running: boolean;
  /** Names the downloaded file. */
  exportName?: string;
}) {
  const { result } = props;
  if (result === null) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-center text-muted-foreground text-sm">
        {props.running ? <Spinner /> : <T>Run a query or click a table to see rows here.</T>}
      </div>
    );
  }
  if (result._tag === "Failed") {
    return (
      <div className="flex flex-1 flex-col gap-1 p-3 text-sm">
        <span className="font-medium text-destructive-foreground">
          <T>Query failed</T>
        </span>
        <span className="break-words font-mono text-muted-foreground text-xs">
          {result.message}
        </span>
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-3 border-b px-3 py-1.5 text-muted-foreground text-xs">
        <span>
          {result.rowCount} <T>rows</T>
        </span>
        <span>{result.durationMs} ms</span>
        {result.truncated ? (
          <span>
            <T>Showing the first 500.</T>
          </span>
        ) : null}
        {result.columns.length > 0 ? (
          <DatabaseResultExport table={result} name={props.exportName ?? ""} />
        ) : null}
      </div>
      <ScrollArea className="min-h-0 flex-1">
        {result.columns.length === 0 ? (
          <p className="p-3 text-muted-foreground text-sm">
            <T>The query ran and returned no rows.</T>
          </p>
        ) : (
          <table className="w-max min-w-full border-collapse font-mono text-xs">
            <thead className="sticky top-0 bg-background">
              <tr>
                {result.columns.map((column) => (
                  <th key={column} className="border-b px-2 py-1 text-left font-semibold">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.rows.map((row, rowIndex) => (
                // oxlint-disable-next-line react/no-array-index-key -- result rows have no identity of their own.
                <tr key={rowIndex} className="hover:bg-accent/50">
                  {row.map((cell, cellIndex) => (
                    <td
                      // oxlint-disable-next-line react/no-array-index-key -- cells are positional.
                      key={cellIndex}
                      className={cn(
                        "max-w-80 truncate border-b px-2 py-1",
                        cell === null && "text-muted-foreground italic",
                      )}
                    >
                      {cell ?? "NULL"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </ScrollArea>
    </div>
  );
}
