import type {
  DatabaseQueryResult,
  DatabaseTable,
  EnvironmentId,
  HttpClientMethod,
  HttpClientSendResult,
  ProjectId,
  WorkspaceDatabase,
  WorkspaceDiscovery,
  WorkspaceRepo,
} from "@t3tools/contracts";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import {
  BuildingIcon,
  DatabaseIcon,
  LockIcon,
  PlayIcon,
  RefreshCwIcon,
  SendIcon,
  ServerIcon,
} from "lucide-react";
import { useEffect, useState } from "react";

import { isElectron } from "~/env";
import { cn } from "~/lib/utils";
import { useProjects } from "~/state/entities";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { DatabaseResult, DatabaseTableList } from "../database/DatabasePanel";
import { HttpClientResponse } from "../httpClient/HttpClientPanel";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { ScrollArea } from "../ui/scroll-area";
import { SidebarInset } from "../ui/sidebar";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbText,
} from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { type ApiEndpoint, fillPath, parseOpenApi } from "./openApi";
import { readStoredToken, writeStoredToken } from "./companyTools.logic";

const AWS_SOURCE_LABEL = "AWS Secrets Manager";
const ENV_SOURCE_LABEL = ".env";

type Selection =
  | { readonly kind: "api"; readonly repo: string }
  | { readonly kind: "database"; readonly id: string };

export function CompanyToolsPage() {
  const gt = useGT();
  const search = useSearch({ from: "/_chat/tools" });
  const navigate = useNavigate();
  const projects = useProjects().filter((project) => !project.isScratch && !project.archivedAt);
  const project =
    projects.find(
      (candidate) => candidate.id === search.project && candidate.environmentId === search.env,
    ) ?? null;

  return (
    <SidebarInset
      {...workspaceAreaProps("company-tools", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="border-b">
          <WorkspaceBreadcrumb ariaLabel={gt`Tools`} className="flex-1">
            <WorkspaceBreadcrumbItem current={project === null}>
              <button
                type="button"
                className="cursor-pointer text-muted-foreground hover:text-foreground"
                onClick={() => void navigate({ to: "/tools", search: {} })}
              >
                <WorkspaceBreadcrumbText>
                  <T>Tools</T>
                </WorkspaceBreadcrumbText>
              </button>
            </WorkspaceBreadcrumbItem>
            {project !== null ? (
              <WorkspaceBreadcrumbItem current>
                <WorkspaceBreadcrumbText>{project.title}</WorkspaceBreadcrumbText>
              </WorkspaceBreadcrumbItem>
            ) : null}
          </WorkspaceBreadcrumb>
        </WorkspacePageHeader>
        {project === null ? (
          <ProjectPicker
            projects={projects}
            onPick={(picked) =>
              void navigate({
                to: "/tools",
                search: { env: picked.environmentId, project: picked.id },
              })
            }
          />
        ) : (
          <CompanyWorkspace
            key={`${project.environmentId}:${project.id}`}
            environmentId={project.environmentId}
            projectId={project.id}
          />
        )}
      </div>
    </SidebarInset>
  );
}

function ProjectPicker(props: {
  projects: ReadonlyArray<EnvironmentProject>;
  onPick: (project: EnvironmentProject) => void;
}) {
  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="mx-auto flex max-w-2xl flex-col gap-3 p-6">
        <p className="text-muted-foreground text-sm">
          <T>Pick a company or project to see its APIs and databases.</T>
        </p>
        {props.projects.map((project) => (
          <button
            key={`${project.environmentId}:${project.id}`}
            type="button"
            onClick={() => props.onPick(project)}
            className="flex items-center gap-3 rounded-lg border px-4 py-3 text-left hover:bg-accent"
          >
            <BuildingIcon className="size-4 shrink-0 text-muted-foreground" />
            <span className="flex min-w-0 flex-col">
              <span className="font-medium text-sm">{project.title}</span>
              <span className="truncate text-muted-foreground text-xs">
                {project.workspaceRoot}
              </span>
            </span>
          </button>
        ))}
      </div>
    </ScrollArea>
  );
}

function CompanyWorkspace(props: { environmentId: EnvironmentId; projectId: ProjectId }) {
  const gt = useGT();
  const { environmentId, projectId } = props;
  const discover = useAtomCommand(serverEnvironment.workspaceToolsDiscover);
  const [discovery, setDiscovery] = useState<WorkspaceDiscovery | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [envName, setEnvName] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);

  // A new object asks the effect to read the project again.
  const [discoveryRequest, setDiscoveryRequest] = useState(() => ({ projectId }));
  const failedMessage = gt`Could not read this project's repos.`;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the project's repos and .env files from the server.
  useEffect(() => {
    let cancelled = false;
    void discover({ environmentId, input: { projectId: discoveryRequest.projectId } }).then(
      (response) => {
        if (cancelled) return;
        if (response._tag !== "Success") {
          setError(failedMessage);
          return;
        }
        setError(null);
        setDiscovery(response.value);
        setEnvName((current) => current ?? response.value.environments[0]?.name ?? null);
        const firstApi = response.value.repos.find((repo) => repo.openApiPath !== null);
        setSelection(
          (current) => current ?? (firstApi ? { kind: "api", repo: firstApi.name } : null),
        );
      },
    );
    return () => {
      cancelled = true;
    };
  }, [environmentId, discover, failedMessage, discoveryRequest]);

  if (error !== null) {
    return <p className="p-6 text-destructive-foreground text-sm">{error}</p>;
  }
  if (discovery === null) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Spinner />
      </div>
    );
  }

  const environment = discovery.environments.find((item) => item.name === envName) ?? null;
  const apis = discovery.repos.filter(
    (repo) => repo.localUrl !== null && repo.openApiPath !== null,
  );
  const selectedRepo =
    selection?.kind === "api" ? apis.find((repo) => repo.name === selection.repo) : undefined;
  const selectedDatabase =
    selection?.kind === "database"
      ? environment?.databases.find((database) => database.id === selection.id)
      : undefined;

  return (
    <div className="flex min-h-0 flex-1">
      <section className="flex min-h-0 w-72 shrink-0 flex-col border-r">
        <div className="flex flex-col gap-2 border-b p-3">
          <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
            <T>Environment</T>
          </span>
          <ToggleGroup
            aria-label={gt`Environment`}
            className="flex-wrap"
            value={envName === null ? [] : [envName]}
            onValueChange={(next) => {
              const value = next[0];
              if (typeof value === "string") setEnvName(value);
            }}
          >
            {discovery.environments.map((item) => (
              <Toggle key={item.name} value={item.name}>
                {item.readOnly ? <LockIcon /> : null}
                {item.name}
              </Toggle>
            ))}
          </ToggleGroup>
          {environment?.readOnly ? (
            <span className="text-muted-foreground text-xs">
              <T>Production: queries always run read-only.</T>
            </span>
          ) : null}
        </div>
        <ScrollArea className="min-h-0 flex-1">
          <div className="flex flex-col gap-1 p-2">
            <span className="px-2 pt-1 font-medium text-muted-foreground text-xs uppercase tracking-wide">
              <T>APIs</T>
            </span>
            {apis.length === 0 ? (
              <span className="px-2 text-muted-foreground text-xs">
                <T>No API with OpenAPI docs found.</T>
              </span>
            ) : null}
            {apis.map((repo) => (
              <NavRow
                key={repo.name}
                icon={<ServerIcon />}
                title={repo.name}
                detail={repo.kind}
                active={selection?.kind === "api" && selection.repo === repo.name}
                onClick={() => setSelection({ kind: "api", repo: repo.name })}
              />
            ))}
            <span className="px-2 pt-3 font-medium text-muted-foreground text-xs uppercase tracking-wide">
              <T>Databases</T>
            </span>
            {environment === null || environment.databases.length === 0 ? (
              <span className="px-2 text-muted-foreground text-xs">
                <T>No database settings in this environment's .env files.</T>
              </span>
            ) : null}
            {environment?.databases.map((database) => (
              <NavRow
                key={database.id}
                icon={<DatabaseIcon />}
                title={database.repo}
                detail={database.source === "aws-secret" ? AWS_SOURCE_LABEL : ENV_SOURCE_LABEL}
                active={selection?.kind === "database" && selection.id === database.id}
                onClick={() => setSelection({ kind: "database", id: database.id })}
              />
            ))}
          </div>
        </ScrollArea>
        <div className="border-t p-2">
          <Button
            size="xs"
            variant="ghost-muted"
            onClick={() => setDiscoveryRequest({ projectId })}
          >
            <RefreshCwIcon />
            <T>Read .env files again</T>
          </Button>
        </div>
      </section>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {selectedRepo !== undefined && envName !== null ? (
          <ApiView
            key={`${selectedRepo.name}:${envName}`}
            environmentId={environmentId}
            projectId={projectId}
            envName={envName}
            repo={selectedRepo}
          />
        ) : selectedDatabase !== undefined && environment !== null ? (
          <DatabaseView
            key={`${selectedDatabase.id}:${environment.name}`}
            environmentId={environmentId}
            projectId={projectId}
            envName={environment.name}
            readOnly={environment.readOnly}
            database={selectedDatabase}
          />
        ) : (
          <p className="m-auto p-6 text-center text-muted-foreground text-sm">
            <T>Pick an API or a database on the left.</T>
          </p>
        )}
      </div>
    </div>
  );
}

function NavRow(props: {
  icon: React.ReactNode;
  title: string;
  detail: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      className={cn(
        "flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-muted-foreground",
        props.active && "bg-accent",
      )}
    >
      {props.icon}
      <span className="min-w-0 flex-1 truncate">{props.title}</span>
      <span className="shrink-0 text-muted-foreground text-xs">{props.detail}</span>
    </button>
  );
}

function ApiView(props: {
  environmentId: EnvironmentId;
  projectId: ProjectId;
  envName: string;
  repo: WorkspaceRepo;
}) {
  const gt = useGT();
  const { environmentId } = props;
  const send = useAtomCommand(serverEnvironment.httpClientSend);
  const tokenKey = `${props.projectId}:${props.envName}:${props.repo.name}`;
  const [baseUrl, setBaseUrl] = useState(
    props.envName === "local" ? (props.repo.localUrl ?? "") : "",
  );
  const [token, setToken] = useState(() => readStoredToken(tokenKey));
  const [endpoints, setEndpoints] = useState<ReadonlyArray<ApiEndpoint> | null>(null);
  const [specError, setSpecError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [method, setMethod] = useState<HttpClientMethod>("GET");
  const [path, setPath] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<HttpClientSendResult | null>(null);

  // A new object asks the effect to fetch the OpenAPI document again.
  const [specRequest, setSpecRequest] = useState(() =>
    baseUrl.trim() === "" || props.repo.openApiPath === null
      ? null
      : { url: `${baseUrl.replace(/\/+$/, "")}${props.repo.openApiPath}` },
  );
  const offlineMessage = gt`The API did not answer. Is it running? Start it from the project's scripts.`;
  const loadSpec = () => {
    if (baseUrl.trim() === "" || props.repo.openApiPath === null) return;
    setSpecError(null);
    setEndpoints(null);
    setSpecRequest({ url: `${baseUrl.replace(/\/+$/, "")}${props.repo.openApiPath}` });
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches the API's OpenAPI document from the running server.
  useEffect(() => {
    if (specRequest === null) return;
    let cancelled = false;
    void send({
      environmentId,
      input: { request: { method: "GET", url: specRequest.url, headers: [], body: "" } },
    }).then((response) => {
      if (cancelled) return;
      if (response._tag !== "Success" || response.value._tag === "Failed") {
        setSpecError(offlineMessage);
        return;
      }
      if (response.value.status >= 400) {
        setSpecError(`HTTP ${response.value.status}`);
        return;
      }
      setEndpoints(parseOpenApi(response.value.body));
    });
    return () => {
      cancelled = true;
    };
  }, [environmentId, send, specRequest, offlineMessage]);

  const pick = (endpoint: ApiEndpoint) => {
    setMethod(endpoint.method);
    setPath(fillPath(endpoint.path));
    setBody(endpoint.bodyExample);
    setResult(null);
  };

  const run = async () => {
    if (baseUrl.trim() === "" || path === "" || sending) return;
    setSending(true);
    const headers = [
      { name: "Content-Type", value: "application/json", enabled: body.trim() !== "" },
      {
        name: "Authorization",
        value: /^bearer\s/i.test(token.trim()) ? token.trim() : `Bearer ${token.trim()}`,
        enabled: token.trim() !== "",
      },
    ];
    const response = await send({
      environmentId,
      input: {
        request: { method, url: `${baseUrl.replace(/\/+$/, "")}${path}`, headers, body },
      },
    });
    setSending(false);
    setResult(
      response._tag === "Success"
        ? response.value
        : { _tag: "Failed", message: gt`The server could not send this request.`, timedOut: false },
    );
  };

  const needle = filter.trim().toLowerCase();
  const visible = (endpoints ?? []).filter(
    (endpoint) =>
      needle === "" ||
      endpoint.path.toLowerCase().includes(needle) ||
      endpoint.summary.toLowerCase().includes(needle) ||
      endpoint.tag.toLowerCase().includes(needle),
  );

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-h-0 w-80 shrink-0 flex-col border-r">
        <div className="flex flex-col gap-1.5 border-b p-2">
          <div className="flex items-center gap-1.5">
            <Input
              size="sm"
              value={baseUrl}
              placeholder={gt`Base URL of this environment`}
              aria-label={gt`Base URL`}
              onChange={(event) => setBaseUrl(event.target.value)}
            />
            <Button size="icon-xs" variant="ghost" aria-label={gt`Load routes`} onClick={loadSpec}>
              <RefreshCwIcon />
            </Button>
          </div>
          <Input
            size="sm"
            type="password"
            value={token}
            placeholder={gt`Token (sent as Bearer)`}
            aria-label={gt`Token`}
            onChange={(event) => {
              setToken(event.target.value);
              writeStoredToken(tokenKey, event.target.value);
            }}
          />
          <Input
            size="sm"
            value={filter}
            placeholder={gt`Filter routes`}
            aria-label={gt`Filter routes`}
            onChange={(event) => setFilter(event.target.value)}
          />
        </div>
        <ScrollArea className="min-h-0 flex-1">
          {specError !== null ? (
            <p className="p-3 text-muted-foreground text-xs">{specError}</p>
          ) : endpoints === null ? (
            <div className="flex justify-center p-4">
              {baseUrl.trim() === "" ? (
                <span className="text-muted-foreground text-xs">
                  <T>Type this environment's base URL to load its routes.</T>
                </span>
              ) : (
                <Spinner />
              )}
            </div>
          ) : (
            <ul className="flex flex-col p-1">
              {visible.map((endpoint) => (
                <li key={`${endpoint.method} ${endpoint.path}`}>
                  <button
                    type="button"
                    onClick={() => pick(endpoint)}
                    className={cn(
                      "flex w-full flex-col rounded-md px-2 py-1 text-left hover:bg-accent",
                      method === endpoint.method && path === fillPath(endpoint.path) && "bg-accent",
                    )}
                  >
                    <span className="flex items-center gap-2 text-sm">
                      <span className="w-12 shrink-0 font-mono text-2xs text-muted-foreground">
                        {endpoint.method}
                      </span>
                      <span className="truncate font-mono text-xs">{endpoint.path}</span>
                    </span>
                    {endpoint.summary !== "" ? (
                      <span className="truncate pl-14 text-muted-foreground text-xs">
                        {endpoint.summary}
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </ScrollArea>
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <form
          className="flex shrink-0 flex-col gap-2 border-b p-2"
          onSubmit={(event) => {
            event.preventDefault();
            void run();
          }}
        >
          <div className="flex items-center gap-1.5">
            <span className="w-16 shrink-0 font-mono text-sm">{method}</span>
            <Input
              size="sm"
              value={path}
              placeholder={gt`Pick a route on the left`}
              aria-label={gt`Path`}
              onChange={(event) => setPath(event.target.value)}
            />
            <Button size="xs" type="submit" disabled={sending || path === ""}>
              {sending ? <Spinner /> : <SendIcon />}
              <T>Send</T>
            </Button>
          </div>
          {method !== "GET" && method !== "HEAD" ? (
            <Textarea
              size="sm"
              rows={8}
              value={body}
              aria-label={gt`Request body`}
              onChange={(event) => setBody(event.target.value)}
            />
          ) : null}
        </form>
        <HttpClientResponse
          result={result}
          tab="body"
          onTabChange={() => undefined}
          sending={sending}
        />
      </div>
    </div>
  );
}

function DatabaseView(props: {
  environmentId: EnvironmentId;
  projectId: ProjectId;
  envName: string;
  readOnly: boolean;
  database: WorkspaceDatabase;
}) {
  const gt = useGT();
  const { environmentId } = props;
  const ref = {
    projectId: props.projectId,
    environment: props.envName,
    databaseId: props.database.id,
  };
  const readSchema = useAtomCommand(serverEnvironment.workspaceToolsSchema);
  const runQuery = useAtomCommand(serverEnvironment.workspaceToolsQuery);
  const [tables, setTables] = useState<ReadonlyArray<DatabaseTable> | null>(null);
  const [schemaError, setSchemaError] = useState<string | null>(null);
  const [sql, setSql] = useState("select now();");
  const [allowWrites, setAllowWrites] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<DatabaseQueryResult | null>(null);

  const loadTables = async () => {
    setTables(null);
    setSchemaError(null);
    const response = await readSchema({ environmentId, input: ref });
    if (response._tag !== "Success") {
      setSchemaError(gt`Could not reach this database.`);
      return;
    }
    if (response.value._tag === "Failed") setSchemaError(response.value.message);
    else setTables(response.value.tables);
  };

  const run = async (text: string) => {
    if (text.trim() === "" || running) return;
    setRunning(true);
    const response = await runQuery({
      environmentId,
      input: { ...ref, sql: text, allowWrites: allowWrites && !props.readOnly },
    });
    setRunning(false);
    setResult(
      response._tag === "Success"
        ? response.value
        : { _tag: "Failed", message: gt`The server could not run this query.` },
    );
  };

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-h-0 w-72 shrink-0 flex-col border-r">
        <div className="flex items-center gap-1 border-b px-2 py-1.5">
          <span className="font-medium text-sm">
            <T>Tables</T>
          </span>
          <Button
            size="icon-xs"
            variant="ghost-muted"
            className="ml-auto"
            aria-label={gt`Reload tables`}
            onClick={() => void loadTables()}
          >
            <RefreshCwIcon />
          </Button>
        </div>
        <DatabaseTableList
          tables={tables}
          error={schemaError}
          onLoad={() => void loadTables()}
          onOpen={(table) => {
            const text = `select * from "${table.schema}"."${table.name}" limit 100;`;
            setSql(text);
            void run(text);
          }}
        />
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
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
            <Button size="xs" type="submit" className="ml-auto" disabled={running}>
              {running ? <Spinner /> : <PlayIcon />}
              <T>Run</T>
            </Button>
          </div>
        </form>
        <DatabaseResult result={result} running={running} />
      </div>
    </div>
  );
}
