import type { ProjectId, ScopedThreadRef, WorkspaceEnvironment } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { DatabaseIcon, LockIcon, PlugIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { useQuietThreadShell } from "~/state/entities";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import { DatabaseView } from "../companyTools/DatabaseView";
import { ScrollArea } from "../ui/scroll-area";
import {
  Select,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectPopup,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { Spinner } from "../ui/spinner";
import DatabasePanel from "./DatabasePanel";
import {
  databaseChoice,
  environmentsWithDatabases,
  MANUAL_CHOICE,
  parseDatabaseChoice,
  readDatabaseChoice,
  validChoice,
  writeDatabaseChoice,
} from "./projectDatabases.logic";

type Loaded =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly environments: ReadonlyArray<WorkspaceEnvironment> };

/**
 * The Database surface: the project's own databases, by environment, ready to query; the
 * connections typed in by hand stay one choice away.
 */
export default function ProjectDatabasesPanel(props: {
  threadRef: ScopedThreadRef;
  /** The project of a new thread, which has no server thread to read it from yet. */
  projectId?: ProjectId | null | undefined;
}) {
  const gt = useGT();
  const { environmentId } = props.threadRef;
  const shellProjectId = useQuietThreadShell(props.threadRef)?.projectId ?? null;
  const projectId = shellProjectId ?? props.projectId ?? null;
  const discover = useAtomCommand(serverEnvironment.workspaceToolsDiscover);
  const [loaded, setLoaded] = useState<Loaded>({ status: "loading" });
  const [choice, setChoice] = useState<string | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the project's databases from its env files on the server.
  useEffect(() => {
    if (projectId === null) return;
    let cancelled = false;
    void discover({ environmentId, input: { projectId } }).then((response) => {
      if (cancelled) return;
      const environments =
        response._tag === "Success" ? environmentsWithDatabases(response.value.environments) : [];
      setLoaded({ status: "ready", environments });
      setChoice(validChoice(readDatabaseChoice(environmentId, projectId), environments));
    });
    return () => {
      cancelled = true;
    };
  }, [environmentId, projectId, discover]);

  if (projectId !== null && loaded.status === "loading") {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner />
      </div>
    );
  }

  const environments = loaded.status === "ready" ? loaded.environments : [];
  if (environments.length === 0 || projectId === null) {
    return <DatabasePanel threadRef={props.threadRef} projectId={projectId} />;
  }

  const choose = (next: string) => {
    setChoice(next);
    writeDatabaseChoice(environmentId, projectId, next);
  };

  const parsed = choice === null ? null : parseDatabaseChoice(choice);
  const environment =
    parsed === null ? undefined : environments.find((item) => item.name === parsed.environment);
  const database = environment?.databases.find((item) => item.id === parsed?.databaseId);

  const labelFor = (value: string) => {
    if (value === MANUAL_CHOICE) return gt`Manual connections`;
    const target = parseDatabaseChoice(value);
    return target === null ? "" : `${target.environment} / ${labelOf(environments, target)}`;
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1.5 border-b p-2">
        <Select
          value={choice ?? ""}
          onValueChange={(next) => {
            if (next !== null && next !== "") choose(next);
          }}
        >
          <SelectTrigger size="sm" className="min-w-0 flex-1" aria-label={gt`Database`}>
            <SelectValue placeholder={gt`Choose a database`}>
              {(value: string) => labelFor(value)}
            </SelectValue>
          </SelectTrigger>
          <SelectPopup>
            {environments.map((item) => (
              <SelectGroup key={item.name}>
                <SelectGroupLabel>
                  <span className="flex items-center gap-1.5">
                    {item.name}
                    {item.readOnly ? <LockIcon className="size-3" /> : null}
                  </span>
                </SelectGroupLabel>
                {item.databases.map((db) => (
                  <SelectItem key={db.id} value={databaseChoice(item.name, db.id)}>
                    {db.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            ))}
            <SelectSeparator />
            <SelectItem value={MANUAL_CHOICE}>
              <T>Manual connections</T>
            </SelectItem>
          </SelectPopup>
        </Select>
      </div>
      {choice === MANUAL_CHOICE ? (
        <div className="min-h-0 flex-1">
          <DatabasePanel threadRef={props.threadRef} projectId={projectId} />
        </div>
      ) : environment !== undefined && database !== undefined ? (
        <DatabaseView
          key={`${environment.name}:${database.id}`}
          environmentId={environmentId}
          projectId={projectId}
          envName={environment.name}
          readOnly={environment.readOnly}
          database={database}
          databases={environment.databases}
          stacked
        />
      ) : (
        <DatabaseTree environments={environments} onChoose={choose} />
      )}
    </div>
  );
}

const labelOf = (
  environments: ReadonlyArray<WorkspaceEnvironment>,
  target: { environment: string; databaseId: string },
) =>
  environments
    .find((item) => item.name === target.environment)
    ?.databases.find((item) => item.id === target.databaseId)?.label ?? target.databaseId;

function DatabaseTree(props: {
  environments: ReadonlyArray<WorkspaceEnvironment>;
  onChoose: (choice: string) => void;
}) {
  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="flex flex-col gap-3 p-2">
        {props.environments.map((environment) => (
          <section key={environment.name} className="flex flex-col">
            <h3 className="flex items-center gap-1.5 px-2 py-1 font-medium text-muted-foreground text-xs">
              {environment.name}
              {environment.readOnly ? (
                <>
                  <LockIcon className="size-3" />
                  <T>read-only</T>
                </>
              ) : null}
            </h3>
            {environment.databases.map((database) => (
              <button
                key={database.id}
                type="button"
                onClick={() => props.onChoose(databaseChoice(environment.name, database.id))}
                className="flex items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-accent"
              >
                <DatabaseIcon className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{database.label}</span>
              </button>
            ))}
          </section>
        ))}
        <button
          type="button"
          onClick={() => props.onChoose(MANUAL_CHOICE)}
          className="flex items-center gap-2 rounded-md px-2 py-1 text-left text-muted-foreground text-sm hover:bg-accent"
        >
          <PlugIcon className="size-3.5 shrink-0" />
          <T>Manual connections</T>
        </button>
      </div>
    </ScrollArea>
  );
}
