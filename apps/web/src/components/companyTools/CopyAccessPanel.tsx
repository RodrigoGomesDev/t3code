import type { DatabaseQueryResult } from "@t3tools/contracts";
import { msg, T, useGT, Var } from "gt-react";
import {
  CheckIcon,
  CopyIcon,
  LockIcon,
  SearchIcon,
  TerminalIcon,
  UserRoundPlusIcon,
  XIcon,
} from "lucide-react";
import { useRef, useState } from "react";

import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";

import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";
import {
  type AccessModel,
  type AccessTable,
  accessRowsSql,
  copyAccessSql,
  diffGrants,
  grantLabel,
  resultRecords,
  searchUsersSql,
  tableKey,
} from "./access.logic";
import { type DatabaseTarget, type RowRecord, userLabel, useReadQuery } from "./accessQuery";

interface GrantRows {
  readonly source: DatabaseQueryResult;
  readonly target: DatabaseQueryResult;
}

const accessKey = (access: AccessTable) => `${tableKey(access.table)}:${access.userColumn}`;

/**
 * "Make this user's access the same as someone else's": pick the model user, see what would be
 * added and removed, and get one SQL script for it. It only reads; the script is copied or opened
 * in the SQL editor, where running it is up to the person.
 */
export function CopyAccessPanel(props: {
  target: DatabaseTarget;
  model: AccessModel;
  user: RowRecord;
  onClose: () => void;
  onOpenSql: ((sql: string) => void) | null;
}) {
  const gt = useGT();
  const { model, user } = props;
  const read = useReadQuery(props.target);
  const [term, setTerm] = useState("");
  const [searching, setSearching] = useState(false);
  const [candidates, setCandidates] = useState<DatabaseQueryResult | null>(null);
  const [source, setSource] = useState<RowRecord | null>(null);
  const [grants, setGrants] = useState<ReadonlyMap<string, GrantRows>>(new Map());
  const [removeExtra, setRemoveExtra] = useState(false);
  const pickToken = useRef(0);
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    timeout: 1500,
    target: {
      target: "SQL",
      unavailableMessage: msg("Clipboard API is unavailable while copying SQL."),
      failureMessage: msg("Failed to copy SQL to the clipboard."),
    },
  });

  const userKey = user.get(model.keyColumn) ?? null;
  const targetName = userLabel(model, user);

  const search = async () => {
    if (searching) return;
    setSearching(true);
    const next = await read(searchUsersSql(model, term));
    setSearching(false);
    setCandidates(next);
  };

  const pick = (picked: RowRecord) => {
    const token = ++pickToken.current;
    setSource(picked);
    setGrants(new Map());
    for (const access of model.accessTables) {
      const from = picked.get(access.userKeyColumn);
      const to = user.get(access.userKeyColumn);
      if (from === undefined || from === null || to === undefined || to === null) continue;
      void Promise.all([read(accessRowsSql(access, from)), read(accessRowsSql(access, to))]).then(
        ([sourceRows, targetRows]) => {
          if (token !== pickToken.current) return;
          setGrants((current) =>
            new Map(current).set(accessKey(access), { source: sourceRows, target: targetRows }),
          );
        },
      );
    }
  };

  const others = (candidates === null ? [] : resultRecords(candidates)).filter(
    (candidate) => candidate.get(model.keyColumn) !== userKey,
  );

  const sourceName = source === null ? "" : userLabel(model, source);
  const tables = model.accessTables.filter(
    (access) =>
      source !== null &&
      source.get(access.userKeyColumn) != null &&
      user.get(access.userKeyColumn) != null,
  );
  const diffs = tables.map((access) => {
    const rows = grants.get(accessKey(access));
    if (rows === undefined) return { access, state: "loading" as const };
    const failed = [rows.source, rows.target].find((result) => result._tag === "Failed");
    if (failed !== undefined && failed._tag === "Failed") {
      return { access, state: "failed" as const, message: failed.message };
    }
    return {
      access,
      state: "ready" as const,
      diff: diffGrants(access, resultRecords(rows.source), resultRecords(rows.target)),
    };
  });
  const directChanges =
    source === null
      ? []
      : model.directReferences.flatMap((relation) => {
          const from = source.get(relation.column) ?? null;
          const to = user.get(relation.column) ?? null;
          return from === to ? [] : [{ column: relation.column, from, to }];
        });
  const loading = diffs.some((item) => item.state === "loading");
  const changes =
    directChanges.length +
    diffs.reduce(
      (total, item) =>
        item.state === "ready"
          ? total + item.diff.add.length + (removeExtra ? item.diff.remove.length : 0)
          : total,
      0,
    );
  const sql =
    source === null || loading || changes === 0
      ? null
      : copyAccessSql(model, source, user, {
          removeExtra,
          sourceLabel: sourceName,
          targetLabel: targetName,
        });

  return (
    <section className="flex flex-col border-b">
      <div className="flex shrink-0 items-center gap-2 border-b bg-muted/40 px-3 py-1.5">
        <UserRoundPlusIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate font-medium text-sm">
          <T>
            Give <Var>{targetName}</Var> the same access as another user
          </T>
        </span>
        <Button
          className="ml-auto"
          size="icon-xs"
          variant="ghost-muted"
          aria-label={gt`Close`}
          onClick={props.onClose}
        >
          <XIcon />
        </Button>
      </div>
      <div className="flex flex-col gap-2 p-3">
        <form
          className="flex items-center gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            void search();
          }}
        >
          <Input
            size="sm"
            value={term}
            placeholder={gt`Who should they match? Email, name or username`}
            aria-label={gt`Search the user to copy access from`}
            onChange={(event) => setTerm(event.target.value)}
          />
          <Button size="icon-xs" type="submit" aria-label={gt`Search`} disabled={searching}>
            {searching ? <Spinner /> : <SearchIcon />}
          </Button>
        </form>
        {candidates === null ? null : candidates._tag === "Failed" ? (
          <p className="break-words font-mono text-destructive-foreground text-xs">
            {candidates.message}
          </p>
        ) : others.length === 0 ? (
          <p className="text-muted-foreground text-xs">
            <T>No other user matches this search.</T>
          </p>
        ) : (
          <div className="flex max-h-32 flex-wrap gap-1 overflow-y-auto">
            {others.map((candidate, index) => {
              const key = candidate.get(model.keyColumn) ?? `#${index}`;
              return (
                <Button
                  key={key}
                  size="xs"
                  variant={
                    source !== null &&
                    source.get(model.keyColumn) === candidate.get(model.keyColumn)
                      ? "default"
                      : "outline"
                  }
                  onClick={() => pick(candidate)}
                >
                  {userLabel(model, candidate)}
                </Button>
              );
            })}
          </div>
        )}
      </div>
      {source === null ? null : (
        <div className="flex flex-col gap-3 border-t p-3">
          <p className="text-sm">
            <T>
              What changes for <Var>{targetName}</Var> to match <Var>{sourceName}</Var>:
            </T>
          </p>
          {diffs.map((item) => (
            <div key={accessKey(item.access)} className="flex flex-col gap-1">
              <span className="font-mono text-muted-foreground text-xs">
                {tableKey(item.access.table)}
              </span>
              {item.state === "loading" ? (
                <Spinner />
              ) : item.state === "failed" ? (
                <p className="break-words font-mono text-destructive-foreground text-xs">
                  {item.message}
                </p>
              ) : (
                <div className="flex flex-wrap items-center gap-1">
                  {item.diff.add.map((row) => (
                    <Badge key={`add:${grantLabel(item.access, row)}`} variant="success">
                      + {grantLabel(item.access, row)}
                    </Badge>
                  ))}
                  {item.diff.remove.map((row) =>
                    removeExtra ? (
                      <Badge key={`remove:${grantLabel(item.access, row)}`} variant="error">
                        − {grantLabel(item.access, row)}
                      </Badge>
                    ) : (
                      <Badge
                        key={`keep:${grantLabel(item.access, row)}`}
                        variant="outline"
                        title={gt`Only ${{ name: targetName }} has this; it is kept.`}
                      >
                        {grantLabel(item.access, row)}
                      </Badge>
                    ),
                  )}
                  {item.diff.add.length === 0 && item.diff.remove.length === 0 ? (
                    <span className="text-muted-foreground text-xs">
                      <T>Already the same.</T>
                    </span>
                  ) : item.diff.same > 0 ? (
                    <span className="text-muted-foreground text-xs">
                      <T>
                        <Var>{item.diff.same}</Var> already shared
                      </T>
                    </span>
                  ) : null}
                </div>
              )}
            </div>
          ))}
          {directChanges.map((change) => (
            <div key={change.column} className="flex flex-col gap-1">
              <span className="font-mono text-muted-foreground text-xs">
                {model.users.name}.{change.column}
              </span>
              <span className="font-mono text-xs">
                {change.to ?? "NULL"} → {change.from ?? "NULL"}
              </span>
            </div>
          ))}
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={removeExtra}
              onCheckedChange={(checked) => setRemoveExtra(checked === true)}
            />
            <T>
              Also remove what <Var>{targetName}</Var> has and <Var>{sourceName}</Var> does not
            </T>
          </label>
          {loading ? null : sql === null ? (
            <p className="text-muted-foreground text-sm">
              <T>Nothing to change: they already have the same access.</T>
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              <pre className="max-h-64 overflow-auto rounded-md border bg-muted/40 p-2 font-mono text-xs">
                {sql}
              </pre>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button size="xs" variant="outline" onClick={() => copyToClipboard(sql, undefined)}>
                  {isCopied ? <CheckIcon /> : <CopyIcon />}
                  <T>Copy SQL</T>
                </Button>
                {props.onOpenSql !== null && !props.target.readOnly ? (
                  <Button size="xs" variant="outline" onClick={() => props.onOpenSql?.(sql)}>
                    <TerminalIcon />
                    <T>Open in the SQL editor</T>
                  </Button>
                ) : null}
                {props.target.readOnly ? (
                  <span className="flex items-center gap-1 text-muted-foreground text-xs">
                    <LockIcon className="size-3" />
                    <T>Read-only here: Kov never runs it. Copy it and run it where you may.</T>
                  </span>
                ) : (
                  <span className="text-muted-foreground text-xs">
                    <T>Review it before running. It runs in one transaction.</T>
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
