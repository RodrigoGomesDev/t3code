import type { EnvironmentId, ProjectId, WorkspaceLogsResult } from "@t3tools/contracts";
import { part, plural, T, useGT, Var } from "gt-react";
import { RefreshCwIcon, SearchIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { ScrollArea } from "../ui/scroll-area";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { logsPrompt } from "./askAi.logic";
import { AskAiButton } from "./AskAiButton";

const LOG_LIMIT = 300;
const GROUP_KEY_PREFIX = "kov:logs-group:";

const readGroup = (key: string) => {
  try {
    return globalThis.localStorage?.getItem(`${GROUP_KEY_PREFIX}${key}`) ?? null;
  } catch {
    return null;
  }
};

const writeGroup = (key: string, group: string) => {
  try {
    globalThis.localStorage?.setItem(`${GROUP_KEY_PREFIX}${key}`, group);
  } catch {
    // Storage may be full or disabled; the group is only a convenience.
  }
};

const formatTime = (timestamp: number, withDate: boolean) => {
  const date = new Date(timestamp);
  const time = date.toLocaleTimeString(undefined, { hour12: false });
  return withDate ? `${date.toLocaleDateString()} ${time}` : time;
};

/** CloudWatch logs of one environment, read with the AWS profile its `.kov/env` file names. */
export function LogsView(props: {
  environmentId: EnvironmentId;
  projectId: ProjectId;
  envName: string;
  awsProfile: string;
}) {
  const gt = useGT();
  const { environmentId, projectId, envName } = props;
  const storageKey = `${projectId}:${envName}`;
  const listGroups = useAtomCommand(serverEnvironment.workspaceToolsLogGroups);
  const readLogs = useAtomCommand(serverEnvironment.workspaceToolsLogs);
  const [groups, setGroups] = useState<ReadonlyArray<string> | null>(null);
  const [groupsError, setGroupsError] = useState<string | null>(null);
  const [group, setGroup] = useState<string | null>(() => readGroup(storageKey));
  const [filterPattern, setFilterPattern] = useState("");
  const [minutes, setMinutes] = useState<number>(60);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<WorkspaceLogsResult | null>(null);
  // What produced the shown events, for the Ask AI draft.
  const [shownQuery, setShownQuery] = useState<{
    group: string;
    filterPattern: string;
    minutes: number;
  } | null>(null);
  const [groupsRequest, setGroupsRequest] = useState(() => ({ envName }));
  // Only the latest search may write its results.
  const searchToken = useRef(0);
  const unreachableMessage = gt`Could not reach the server.`;
  const periods = [
    { minutes: 15, label: gt`15 min` },
    { minutes: 60, label: gt`1 h` },
    { minutes: 360, label: gt`6 h` },
    { minutes: 1440, label: gt`24 h` },
    { minutes: 10080, label: gt`7 days` },
  ];

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- lists the environment's log groups from AWS when the view opens.
  useEffect(() => {
    let cancelled = false;
    void listGroups({
      environmentId,
      input: { projectId, environment: groupsRequest.envName },
    }).then((response) => {
      if (cancelled) return;
      if (response._tag !== "Success") {
        setGroupsError(unreachableMessage);
        return;
      }
      if (response.value._tag === "Failed") {
        setGroupsError(response.value.message);
        return;
      }
      const names = response.value.groups;
      setGroups(names);
      setGroup((current) =>
        current !== null && names.includes(current) ? current : (names[0] ?? null),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [environmentId, projectId, groupsRequest, listGroups, unreachableMessage]);

  const search = async () => {
    if (group === null) return;
    const token = ++searchToken.current;
    setLoading(true);
    const query = { group, filterPattern, minutes };
    const response = await readLogs({
      environmentId,
      input: {
        projectId,
        environment: envName,
        logGroup: group,
        filterPattern,
        minutes,
        limit: LOG_LIMIT,
      },
    });
    if (token !== searchToken.current) return;
    setLoading(false);
    setShownQuery(query);
    setResult(
      response._tag === "Success"
        ? response.value
        : { _tag: "Failed", message: unreachableMessage },
    );
  };

  const pickGroup = (value: string) => {
    setGroup(value);
    writeGroup(storageKey, value);
  };

  const events = result?._tag === "Events" ? result.events : [];
  const spansDays =
    events.length > 0 &&
    new Date(events[0]?.timestamp ?? 0).toDateString() !==
      new Date(events.at(-1)?.timestamp ?? 0).toDateString();

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col gap-2 border-b p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-sm">
            <T>CloudWatch logs</T>
          </span>
          <span className="text-muted-foreground text-xs">
            <T>
              AWS profile{" "}
              <code>
                <Var>{props.awsProfile}</Var>
              </code>
            </T>
          </span>
          <Button
            size="xs"
            variant="ghost-muted"
            className="ml-auto"
            onClick={() => {
              setGroups(null);
              setGroupsError(null);
              setGroupsRequest({ envName });
            }}
          >
            <RefreshCwIcon />
            <T>Reload groups</T>
          </Button>
        </div>
        {groupsError !== null ? (
          <p className="whitespace-pre-wrap text-destructive-foreground text-xs">{groupsError}</p>
        ) : groups === null ? (
          <div className="flex items-center gap-2 text-muted-foreground text-xs">
            <Spinner />
            <T>Reading log groups from AWS…</T>
          </div>
        ) : groups.length === 0 ? (
          <p className="text-muted-foreground text-xs">
            <T>No log group found for this AWS profile.</T>
          </p>
        ) : (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void search();
            }}
          >
            <Select
              value={group ?? ""}
              onValueChange={(value) => {
                if (typeof value === "string" && value !== "") pickGroup(value);
              }}
            >
              <SelectTrigger aria-label={gt`Log group`} className="min-w-56 max-w-full" size="sm">
                <SelectValue>{group ?? gt`Log group`}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {groups.map((name) => (
                  <SelectItem key={name} value={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
            <Input
              size="sm"
              className="min-w-40 flex-1"
              placeholder={gt`Filter, e.g. ERROR or "user 42"`}
              aria-label={gt`Filter pattern`}
              value={filterPattern}
              onChange={(event) => setFilterPattern(event.target.value)}
            />
            <ToggleGroup
              aria-label={gt`Period`}
              value={[String(minutes)]}
              onValueChange={(next) => {
                const value = Number(next[0]);
                if (Number.isFinite(value) && value > 0) setMinutes(value);
              }}
            >
              {periods.map((period) => (
                <Toggle key={period.minutes} value={String(period.minutes)}>
                  {period.label}
                </Toggle>
              ))}
            </ToggleGroup>
            <Button size="sm" type="submit" disabled={group === null || loading}>
              {loading ? <Spinner /> : <SearchIcon />}
              <T>Search</T>
            </Button>
          </form>
        )}
      </div>
      {result === null ? (
        <p className="p-4 text-muted-foreground text-xs">
          <T>
            Pick a log group and search. A filter pattern narrows the events, like ERROR or a
            request id; leave it empty to see everything in the period.
          </T>
        </p>
      ) : result._tag === "Failed" ? (
        <p className="whitespace-pre-wrap p-4 text-destructive-foreground text-xs">
          {result.message}
        </p>
      ) : (
        <>
          <div className="flex shrink-0 items-center gap-2 border-b px-3 py-1.5 text-muted-foreground text-xs">
            <span>
              {result.truncated ? (
                <T>
                  Showing the latest <Var>{events.length}</Var> events; there are more. Narrow the
                  filter or the period.
                </T>
              ) : (
                gt`${plural(
                  { count: events.length },
                  {
                    one: part`${{ count: events.length }} event`,
                    other: part`${{ count: events.length }} events, newest first`,
                  },
                )}`
              )}
            </span>
            {shownQuery !== null && events.length > 0 ? (
              <span className="ml-auto">
                <AskAiButton
                  environmentId={environmentId}
                  projectId={projectId}
                  prompt={() =>
                    logsPrompt({
                      envName,
                      logGroup: shownQuery.group,
                      filterPattern: shownQuery.filterPattern,
                      minutes: shownQuery.minutes,
                      events,
                    })
                  }
                />
              </span>
            ) : null}
          </div>
          <ScrollArea className="min-h-0 flex-1">
            <ol className="flex flex-col font-mono text-xs">
              {events.map((event) => (
                <li key={event.id} className="flex gap-3 border-b px-3 py-1 hover:bg-accent/40">
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {formatTime(event.timestamp, spansDays)}
                  </span>
                  <span className="min-w-0 flex-1 whitespace-pre-wrap break-all">
                    {event.message}
                  </span>
                </li>
              ))}
            </ol>
          </ScrollArea>
        </>
      )}
    </div>
  );
}
