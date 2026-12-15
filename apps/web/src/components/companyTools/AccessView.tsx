import type {
  DatabaseQueryResult,
  DatabaseTable,
  EnvironmentId,
  ProjectId,
  WorkspaceDatabase,
} from "@t3tools/contracts";
import { msg, T, useGT, Var } from "gt-react";
import { CheckIcon, CopyIcon, LockIcon, SearchIcon, TerminalIcon, UsersIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { cn } from "~/lib/utils";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import { PageEmptyState } from "../PageEmptyState";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { ScrollArea } from "../ui/scroll-area";
import { Spinner } from "../ui/spinner";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import {
  type AccessModel,
  accessRowsSql,
  deactivateSql,
  detectAccessModel,
  directRowsSql,
  inheritedRowsSql,
  resultRecords,
  revokeSql,
  searchUsersSql,
  statusTone,
  tableKey,
} from "./access.logic";
import { userAccessPrompt } from "./askAi.logic";
import { AskAiButton } from "./AskAiButton";

type RowRecord = ReadonlyMap<string, string | null>;

interface DatabaseTarget {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly envName: string;
  readonly readOnly: boolean;
  readonly database: WorkspaceDatabase;
}

const TONE_VARIANT = { good: "success", bad: "error", neutral: "outline" } as const;

/** Looks up people and what they can reach; it only reads, write helpers are copied as SQL. */
export function AccessView(props: {
  environmentId: EnvironmentId;
  projectId: ProjectId;
  envName: string;
  readOnly: boolean;
  databases: ReadonlyArray<WorkspaceDatabase>;
  onOpenSql: (database: WorkspaceDatabase) => void;
}) {
  const gt = useGT();
  const [databaseId, setDatabaseId] = useState(props.databases[0]?.id ?? null);
  const database =
    props.databases.find((item) => item.id === databaseId) ?? props.databases[0] ?? null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {props.databases.length > 1 ? (
        <div className="flex items-center gap-2 border-b px-2 py-1.5">
          <ToggleGroup
            aria-label={gt`Database`}
            className="flex-wrap"
            value={database === null ? [] : [database.id]}
            onValueChange={(next) => {
              const value = next[0];
              if (typeof value === "string") setDatabaseId(value);
            }}
          >
            {props.databases.map((item) => (
              <Toggle key={item.id} value={item.id}>
                {item.label}
              </Toggle>
            ))}
          </ToggleGroup>
        </div>
      ) : null}
      {database === null ? (
        <p className="m-auto p-6 text-center text-muted-foreground text-sm">
          <T>No database settings in this environment's .env files.</T>
        </p>
      ) : (
        <AccessDatabase
          key={database.id}
          target={{
            environmentId: props.environmentId,
            projectId: props.projectId,
            envName: props.envName,
            readOnly: props.readOnly,
            database,
          }}
          onOpenSql={() => props.onOpenSql(database)}
        />
      )}
    </div>
  );
}

function useReadQuery(target: DatabaseTarget) {
  const runQuery = useAtomCommand(serverEnvironment.workspaceToolsQuery);
  const gt = useGT();
  const failedMessage = gt`The server could not run this query.`;
  return async (sql: string): Promise<DatabaseQueryResult> => {
    const response = await runQuery({
      environmentId: target.environmentId,
      input: {
        projectId: target.projectId,
        environment: target.envName,
        databaseId: target.database.id,
        sql,
        allowWrites: false,
      },
    });
    return response._tag === "Success"
      ? response.value
      : { _tag: "Failed", message: failedMessage };
  };
}

function AccessDatabase(props: { target: DatabaseTarget; onOpenSql: () => void }) {
  const gt = useGT();
  const { target } = props;
  const readSchema = useAtomCommand(serverEnvironment.workspaceToolsSchema);
  const [tables, setTables] = useState<ReadonlyArray<DatabaseTable> | null>(null);
  const [schemaError, setSchemaError] = useState<string | null>(null);
  const unreachableMessage = gt`Could not reach this database.`;
  const { environmentId, projectId, envName } = target;
  const databaseId = target.database.id;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the database's tables and relations from the server.
  useEffect(() => {
    let cancelled = false;
    void readSchema({
      environmentId,
      input: { projectId, environment: envName, databaseId },
    }).then((response) => {
      if (cancelled) return;
      if (response._tag !== "Success") setSchemaError(unreachableMessage);
      else if (response.value._tag === "Failed") setSchemaError(response.value.message);
      else setTables(response.value.tables);
    });
    return () => {
      cancelled = true;
    };
  }, [readSchema, environmentId, projectId, envName, databaseId, unreachableMessage]);

  if (schemaError !== null) {
    return <p className="p-6 text-destructive-foreground text-sm">{schemaError}</p>;
  }
  if (tables === null) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Spinner />
      </div>
    );
  }
  const model = detectAccessModel(tables);
  if (model === null) {
    return (
      <div className="flex flex-1 items-center p-6">
        <PageEmptyState
          icon={<UsersIcon />}
          title={<T>No users table found</T>}
          description={
            <T>
              Access looks for a table named like users, accounts, members, people or customers,
              preferably with an email column, and for tables that point at it with names like
              roles, permissions, groups, memberships or companies. Use the SQL editor to look
              around this database.
            </T>
          }
        >
          <Button size="xs" variant="outline" onClick={props.onOpenSql}>
            <TerminalIcon />
            <T>Open the SQL editor</T>
          </Button>
        </PageEmptyState>
      </div>
    );
  }
  return <AccessSearch target={target} model={model} />;
}

const userLabel = (model: AccessModel, user: RowRecord) =>
  model.identityColumns.map((column) => user.get(column)).find((value) => value) ??
  user.get(model.keyColumn) ??
  "";

function AccessSearch(props: { target: DatabaseTarget; model: AccessModel }) {
  const gt = useGT();
  const { model } = props;
  const read = useReadQuery(props.target);
  const [term, setTerm] = useState("");
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<DatabaseQueryResult | null>(null);
  const [selected, setSelected] = useState<RowRecord | null>(null);
  const [related, setRelated] = useState<ReadonlyMap<string, DatabaseQueryResult>>(new Map());
  // Only the latest picked user may write its access rows.
  const pickToken = useRef(0);

  const pick = (user: RowRecord) => {
    const token = ++pickToken.current;
    setSelected(user);
    setRelated(new Map());
    for (const section of userSections(model, user)) {
      void read(section.sql).then((result) => {
        if (token === pickToken.current) {
          setRelated((current) => new Map(current).set(section.key, result));
        }
      });
    }
  };

  const search = async () => {
    if (searching) return;
    setSearching(true);
    pickToken.current++;
    setSelected(null);
    const next = await read(searchUsersSql(model, term));
    setSearching(false);
    setResult(next);
  };

  const users = result === null ? [] : resultRecords(result);
  const searchedColumns = (
    model.identityColumns.length > 0 ? model.identityColumns : [model.keyColumn]
  ).join(", ");

  return (
    <div className="flex min-h-0 flex-1 max-md:flex-col">
      <div className="flex min-h-0 shrink-0 flex-col max-md:max-h-[45%] max-md:border-b md:w-80 md:border-r">
        <form
          className="flex flex-col gap-1.5 border-b p-2"
          onSubmit={(event) => {
            event.preventDefault();
            void search();
          }}
        >
          <div className="flex items-center gap-1.5">
            <Input
              size="sm"
              value={term}
              placeholder={gt`Email, name or username`}
              aria-label={gt`Search users`}
              onChange={(event) => setTerm(event.target.value)}
            />
            <Button size="icon-xs" type="submit" aria-label={gt`Search`} disabled={searching}>
              {searching ? <Spinner /> : <SearchIcon />}
            </Button>
          </div>
          <span className="truncate text-muted-foreground text-xs">
            <T>
              <Var>{tableKey(model.users)}</Var> by <Var>{searchedColumns}</Var>
            </T>
          </span>
        </form>
        <ScrollArea className="min-h-0 flex-1">
          {result === null ? (
            <p className="p-3 text-muted-foreground text-xs">
              <T>Search to list up to 50 users. An empty search lists the first 50.</T>
            </p>
          ) : result._tag === "Failed" ? (
            <p className="break-words p-3 font-mono text-destructive-foreground text-xs">
              {result.message}
            </p>
          ) : users.length === 0 ? (
            <p className="p-3 text-muted-foreground text-xs">
              <T>No user matches this search.</T>
            </p>
          ) : (
            <ul className="flex flex-col p-1">
              {users.map((user, index) => {
                const key = user.get(model.keyColumn) ?? `#${index}`;
                const secondary = model.identityColumns
                  .map((column) => user.get(column))
                  .filter((value) => value && value !== userLabel(model, user))
                  .join(" · ");
                return (
                  <li key={key}>
                    <button
                      type="button"
                      onClick={() => pick(user)}
                      className={cn(
                        "flex w-full flex-col rounded-md px-2 py-1 text-left hover:bg-accent",
                        selected?.get(model.keyColumn) === user.get(model.keyColumn) && "bg-accent",
                      )}
                    >
                      <span className="truncate text-sm">{userLabel(model, user)}</span>
                      {secondary !== "" ? (
                        <span className="truncate text-muted-foreground text-xs">{secondary}</span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </ScrollArea>
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {selected === null ? (
          <p className="m-auto p-6 text-center text-muted-foreground text-sm">
            <T>Pick a user to see their access.</T>
          </p>
        ) : (
          <AccessUser target={props.target} model={model} user={selected} results={related} />
        )}
      </div>
    </div>
  );
}

interface Section {
  readonly key: string;
  readonly title: string;
  readonly sql: string;
  readonly template: ((row: RowRecord) => string) | null;
}

const userSections = (model: AccessModel, user: RowRecord): ReadonlyArray<Section> => [
  ...model.accessTables.flatMap((access) => {
    const value = user.get(access.userKeyColumn);
    if (value === undefined || value === null) return [];
    return [
      {
        key: `access:${tableKey(access.table)}:${access.userColumn}`,
        title: tableKey(access.table),
        sql: accessRowsSql(access, value),
        template: (row: RowRecord) => revokeSql(access, row),
      },
    ];
  }),
  ...model.directReferences.flatMap((relation) => {
    const value = user.get(relation.column);
    if (value === undefined || value === null) return [];
    return [
      {
        key: `direct:${relation.column}`,
        title: `${model.users.name}.${relation.column} → ${tableKey(relation.target)}`,
        sql: directRowsSql(relation, value),
        template: null,
      },
    ];
  }),
  ...model.inherited.flatMap((inherited) => {
    const sql = inheritedRowsSql(model, inherited, user);
    if (sql === null) return [];
    return [
      {
        key: `inherited:${tableKey(inherited.grant)}:${inherited.via.column}`,
        title: `${tableKey(inherited.via.target)} → ${tableKey(inherited.grant)}`,
        sql,
        template: null,
      },
    ];
  }),
];

function AccessUser(props: {
  target: DatabaseTarget;
  model: AccessModel;
  user: RowRecord;
  results: ReadonlyMap<string, DatabaseQueryResult>;
}) {
  const { model, user, results } = props;
  const sections = userSections(model, user);

  const deactivate = props.target.readOnly ? null : deactivateSql(model, user);
  const statusColumns = new Set(model.statusColumns);

  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="flex flex-col">
        <section className="flex flex-col border-b">
          <div className="flex shrink-0 items-center gap-2 border-b bg-muted/40 px-3 py-1.5">
            <UsersIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate font-medium text-sm">{userLabel(model, user)}</span>
            <span className="truncate text-muted-foreground text-xs">{tableKey(model.users)}</span>
            <span className="ml-auto flex shrink-0 items-center gap-1.5">
              {props.target.readOnly ? (
                <span className="flex items-center gap-1 text-muted-foreground text-xs">
                  <LockIcon className="size-3" />
                  <T>Read-only</T>
                </span>
              ) : null}
              <AskAiButton
                environmentId={props.target.environmentId}
                projectId={props.target.projectId}
                prompt={() =>
                  userAccessPrompt({
                    envName: props.target.envName,
                    readOnly: props.target.readOnly,
                    databaseId: props.target.database.id,
                    databaseLabel: props.target.database.label,
                    usersTable: tableKey(model.users),
                    identity: [
                      ...new Set([
                        model.keyColumn,
                        ...model.identityColumns,
                        ...model.statusColumns,
                      ]),
                    ].map((column) => [column, user.get(column) ?? null] as const),
                    sections: sections.map((section) => ({
                      title: section.title,
                      result: results.get(section.key) ?? null,
                    })),
                  })
                }
              >
                <T>Ask AI about this user's access</T>
              </AskAiButton>
              {deactivate !== null ? <CopySqlButton sql={deactivate} kind="deactivate" /> : null}
            </span>
          </div>
          {model.statusColumns.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 px-3 pt-2">
              {model.statusColumns.map((column) => {
                const value = user.get(column) ?? null;
                return (
                  <Badge key={column} variant={TONE_VARIANT[statusTone(column, value)]}>
                    {column}: {value ?? "NULL"}
                  </Badge>
                );
              })}
            </div>
          ) : null}
          <table className="m-2 w-max border-collapse font-mono text-xs">
            <tbody>
              {[...user.entries()].map(([column, value]) => (
                <tr key={column} className={cn(statusColumns.has(column) && "bg-accent/50")}>
                  <th className="border-b px-2 py-1 text-left font-semibold">{column}</th>
                  <td
                    className={cn(
                      "max-w-120 truncate border-b px-2 py-1",
                      value === null && "text-muted-foreground italic",
                    )}
                  >
                    {value ?? "NULL"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        {sections.length === 0 ? (
          <p className="p-3 text-muted-foreground text-xs">
            <T>No table that grants access points at this users table.</T>
          </p>
        ) : null}
        {sections.map((section) => (
          <AccessSection
            key={section.key}
            title={section.title}
            result={results.get(section.key) ?? null}
            template={props.target.readOnly ? null : section.template}
          />
        ))}
      </div>
    </ScrollArea>
  );
}

function AccessSection(props: {
  title: string;
  result: DatabaseQueryResult | null;
  template: ((row: RowRecord) => string) | null;
}) {
  const { result } = props;
  const records = result === null ? [] : resultRecords(result);
  return (
    <section className="flex flex-col border-b">
      <div className="flex shrink-0 items-center gap-2 border-b bg-muted/40 px-3 py-1.5">
        <span className="truncate font-medium text-sm">{props.title}</span>
        <span className="ml-auto shrink-0 text-muted-foreground text-xs">
          {result === null ? <Spinner /> : result._tag === "Rows" ? result.rowCount : null}
        </span>
      </div>
      {result === null ? null : result._tag === "Failed" ? (
        <p className="break-words p-3 font-mono text-destructive-foreground text-xs">
          {result.message}
        </p>
      ) : records.length === 0 ? (
        <p className="p-3 text-muted-foreground text-xs">
          <T>No rows for this user.</T>
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-max min-w-full border-collapse font-mono text-xs">
            <thead>
              <tr>
                {props.template !== null ? <th className="w-8 border-b" /> : null}
                {result.columns.map((column) => (
                  <th key={column} className="border-b px-2 py-1 text-left font-semibold">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {records.map((record, rowIndex) => (
                // oxlint-disable-next-line react/no-array-index-key -- result rows have no identity of their own.
                <tr key={rowIndex} className="hover:bg-accent/50">
                  {props.template !== null ? (
                    <td className="border-b px-1">
                      <CopySqlButton sql={props.template(record)} kind="revoke" />
                    </td>
                  ) : null}
                  {result.columns.map((column) => {
                    const cell = record.get(column) ?? null;
                    return (
                      <td
                        key={column}
                        className={cn(
                          "max-w-80 truncate border-b px-2 py-1",
                          cell === null && "text-muted-foreground italic",
                        )}
                      >
                        {cell ?? "NULL"}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function CopySqlButton(props: { sql: string; kind: "revoke" | "deactivate" }) {
  const gt = useGT();
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    timeout: 1500,
    target: {
      target: "SQL",
      unavailableMessage: msg("Clipboard API is unavailable while copying SQL."),
      failureMessage: msg("Failed to copy SQL to the clipboard."),
    },
  });
  const label =
    props.kind === "revoke"
      ? gt`Copy SQL that removes this row`
      : gt`Copy SQL that deactivates this user`;
  return props.kind === "revoke" ? (
    <Button
      size="icon-xs"
      variant="ghost-muted"
      aria-label={label}
      title={label}
      onClick={() => copyToClipboard(props.sql, undefined)}
    >
      {isCopied ? <CheckIcon /> : <CopyIcon />}
    </Button>
  ) : (
    <Button
      size="xs"
      variant="outline"
      title={label}
      onClick={() => copyToClipboard(props.sql, undefined)}
    >
      {isCopied ? <CheckIcon /> : <CopyIcon />}
      <T>Copy deactivate SQL</T>
    </Button>
  );
}
