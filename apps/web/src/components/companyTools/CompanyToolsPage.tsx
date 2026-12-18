import type {
  EnvironmentId,
  HttpClientMethod,
  HttpClientSendResult,
  ProjectId,
  WorkspaceAgent,
  WorkspaceDiscovery,
  WorkspaceApiUrl,
  WorkspaceRepo,
} from "@t3tools/contracts";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import {
  ArrowLeftIcon,
  BotIcon,
  BuildingIcon,
  ContactIcon,
  DatabaseIcon,
  FileTextIcon,
  InfoIcon,
  KeyRoundIcon,
  LayoutDashboardIcon,
  LockIcon,
  RefreshCwIcon,
  ScrollTextIcon,
  SendIcon,
  ServerIcon,
  SettingsIcon,
  UsersIcon,
} from "lucide-react";
import { useEffect, useState } from "react";

import { ProjectFavicon } from "../ProjectFavicon";

import { isElectron } from "~/env";
import { cn } from "~/lib/utils";
import { useProjects } from "~/state/entities";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import { workspaceAreaProps } from "../../lib/workspaceFocus";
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
import { filterOperations, operationKey, parseContract } from "./apiContract";
import { ApiContractView } from "./ApiContractView";
import { CompanyOverview } from "./CompanyOverview";
import { AccountsPanel } from "../accounts/AccountsPanel";
import {
  pickEnvironmentName,
  readLastToolsProject,
  type ApiLogin,
  extractToken,
  findLoginEndpoint,
  initialBaseUrl,
  rankApiUrls,
  repoLabel,
  readApiLogin,
  readBaseUrl,
  readStoredToken,
  writeApiLogin,
  writeBaseUrl,
  writeLastToolsProject,
  writeStoredToken,
} from "./companyTools.logic";
import { AccessView } from "./AccessView";
import { httpResponsePrompt } from "./askAi.logic";
import { AskAiButton } from "./AskAiButton";
import { CognitoView } from "./CognitoView";
import { DatabaseView } from "./DatabaseView";
import { LogsView } from "./LogsView";
import { useOpenAgentThread } from "./useOpenAgentThread";

const AWS_SOURCE_LABEL = "AWS Secrets Manager";
const ENV_SOURCE_LABEL = ".env";

type Selection =
  | { readonly kind: "overview" }
  | { readonly kind: "api"; readonly repo: string }
  | { readonly kind: "database"; readonly id: string; readonly sql?: string }
  | { readonly kind: "access" }
  | { readonly kind: "logs" }
  | { readonly kind: "cognito" };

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
              <WorkspaceBreadcrumbItem current className="gap-1.5">
                <ProjectFavicon project={project} className="size-4.5" />
                <WorkspaceBreadcrumbText>{project.title}</WorkspaceBreadcrumbText>
              </WorkspaceBreadcrumbItem>
            ) : null}
          </WorkspaceBreadcrumb>
          {project !== null ? (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => void navigate({ to: "/tools", search: {} })}
            >
              <BuildingIcon />
              <T>Switch company</T>
            </Button>
          ) : null}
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
        <ToolsHelp />
        {props.projects.map((project) => (
          <button
            key={`${project.environmentId}:${project.id}`}
            type="button"
            onClick={() => props.onPick(project)}
            className="flex items-center gap-3 rounded-lg border px-4 py-3 text-left hover:bg-accent"
          >
            <ProjectFavicon project={project} className="size-6" />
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
  const [envName, setEnvName] = useState<string | null>(() => {
    const remembered = readLastToolsProject();
    return remembered?.environmentId === environmentId && remembered.projectId === projectId
      ? remembered.envName
      : null;
  });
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
        const names = response.value.environments.map((item) => item.name);
        setEnvName((current) => pickEnvironmentName(current, names));
        const remembered = readLastToolsProject();
        writeLastToolsProject({
          environmentId,
          projectId,
          envName: pickEnvironmentName(
            remembered?.environmentId === environmentId && remembered.projectId === projectId
              ? remembered.envName
              : null,
            names,
          ),
        });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [environmentId, projectId, discover, failedMessage, discoveryRequest]);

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
  const pickEnvironment = (value: string) => {
    setEnvName(value);
    writeLastToolsProject({ environmentId, projectId, envName: value });
  };

  return (
    <div className="flex min-h-0 flex-1">
      {/* On a phone one side shows at a time: the list, or what was picked in it. */}
      <section
        className={cn(
          "flex min-h-0 shrink-0 flex-col max-md:w-full md:w-56 md:border-r",
          selection !== null && "max-md:hidden",
        )}
      >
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
              if (typeof value !== "string") return;
              pickEnvironment(value);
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
            <NavRow
              icon={<LayoutDashboardIcon />}
              title={gt`Overview`}
              detail=""
              active={selection === null || selection.kind === "overview"}
              onClick={() => setSelection({ kind: "overview" })}
            />
            {(discovery.agents ?? []).length > 0 ? (
              <>
                <span className="px-2 pt-1 font-medium text-muted-foreground text-xs uppercase tracking-wide">
                  <T>Agents</T>
                </span>
                {(discovery.agents ?? []).map((agent) => (
                  <AgentRow
                    key={agent.id}
                    environmentId={environmentId}
                    projectId={projectId}
                    agent={agent}
                  />
                ))}
              </>
            ) : null}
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
                title={repoLabel(discovery.labels, repo.name) ?? repo.name}
                detail={repoLabel(discovery.labels, repo.name) === null ? repo.kind : repo.name}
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
            <span className="px-2 pt-3 font-medium text-muted-foreground text-xs uppercase tracking-wide">
              <T>Access</T>
            </span>
            <NavRow
              icon={<UsersIcon />}
              title={gt`Users and permissions`}
              detail={environment?.readOnly ? gt`read-only` : ""}
              active={selection?.kind === "access"}
              onClick={() => setSelection({ kind: "access" })}
            />
            {environment?.awsProfile ? (
              <NavRow
                icon={<ContactIcon />}
                title={gt`Cognito users`}
                detail={gt`every pool`}
                active={selection?.kind === "cognito"}
                onClick={() => setSelection({ kind: "cognito" })}
              />
            ) : null}
            {environment?.awsProfile ? (
              <>
                <span className="px-2 pt-3 font-medium text-muted-foreground text-xs uppercase tracking-wide">
                  <T>Logs</T>
                </span>
                <NavRow
                  icon={<ScrollTextIcon />}
                  title={gt`CloudWatch logs`}
                  detail={environment.awsProfile}
                  active={selection?.kind === "logs"}
                  onClick={() => setSelection({ kind: "logs" })}
                />
              </>
            ) : null}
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
      <div
        className={cn(
          "flex min-h-0 min-w-0 flex-1 flex-col",
          selection === null && "max-md:hidden",
        )}
      >
        <div className="flex shrink-0 items-center border-b px-2 py-1 md:hidden">
          <Button size="xs" variant="ghost" onClick={() => setSelection(null)}>
            <ArrowLeftIcon />
            <T>APIs and databases</T>
          </Button>
        </div>
        {selectedRepo !== undefined && envName !== null ? (
          <ApiView
            key={`${selectedRepo.name}:${envName}`}
            environmentId={environmentId}
            projectId={projectId}
            envName={envName}
            repo={selectedRepo}
            apiUrls={environment?.apiUrls ?? []}
          />
        ) : selectedDatabase !== undefined && environment !== null ? (
          <DatabaseView
            key={`${selectedDatabase.id}:${environment.name}`}
            environmentId={environmentId}
            projectId={projectId}
            envName={environment.name}
            readOnly={environment.readOnly}
            database={selectedDatabase}
            databases={environment.databases}
            initialSql={selection?.kind === "database" ? selection.sql : undefined}
          />
        ) : selection?.kind === "access" && environment !== null ? (
          <AccessView
            key={environment.name}
            environmentId={environmentId}
            projectId={projectId}
            envName={environment.name}
            readOnly={environment.readOnly}
            databases={environment.databases}
            onOpenSql={(database, sql) =>
              setSelection({
                kind: "database",
                id: database.id,
                ...(sql === undefined ? {} : { sql }),
              })
            }
          />
        ) : selection?.kind === "cognito" && environment?.awsProfile ? (
          <CognitoView
            key={environment.name}
            environmentId={environmentId}
            projectId={projectId}
            envName={environment.name}
            awsProfile={environment.awsProfile}
          />
        ) : selection?.kind === "logs" && environment?.awsProfile ? (
          <LogsView
            key={environment.name}
            environmentId={environmentId}
            projectId={projectId}
            envName={environment.name}
            awsProfile={environment.awsProfile}
          />
        ) : apis.length === 0 &&
          discovery.environments.every((item) => item.databases.length === 0) &&
          (discovery.agents ?? []).length === 0 ? (
          <ScrollArea className="min-h-0 flex-1">
            <div className="mx-auto flex max-w-2xl flex-col gap-3 p-6">
              <p className="font-medium text-sm">
                <T>No API or database was found in this project yet.</T>
              </p>
              <ToolsHelp />
              <AccountsPanel
                environmentId={environmentId}
                projectId={projectId}
                projectName={null}
              />
            </div>
          </ScrollArea>
        ) : (
          <CompanyOverview
            environmentId={environmentId}
            projectId={projectId}
            discovery={discovery}
            envName={envName}
            onPickEnvironment={pickEnvironment}
            onOpenApi={(repo) => setSelection({ kind: "api", repo: repo.name })}
            onOpenDatabase={(database) => setSelection({ kind: "database", id: database.id })}
            onOpenAccess={() => setSelection({ kind: "access" })}
          />
        )}
      </div>
    </div>
  );
}

/** What the page reads and what it will not do, for someone opening it the first time. */
function ToolsHelp() {
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/40 px-4 py-3 text-muted-foreground text-xs">
      <span className="flex items-center gap-1.5 font-medium text-foreground text-sm">
        <InfoIcon className="size-3.5" />
        <T>How this page works</T>
      </span>
      <T>
        <p>
          Databases come from each repo's <code>.env</code> file (the <code>local</code>{" "}
          environment) and its <code>.env.&lt;environment&gt;</code> files, like{" "}
          <code>.env.staging</code> or <code>.env.production</code>.
        </p>
      </T>
      <T>
        <p>APIs come from the Swagger or OpenAPI docs that each repo's dev server serves.</p>
      </T>
      <T>
        <p>Production is always read-only: queries there can never change data.</p>
      </T>
      <T>
        <p>
          The AI can use the same tools in this project's threads. Use Ask AI next to a result to
          start a thread about it; nothing is sent until you send it.
        </p>
      </T>
    </div>
  );
}

/** GET reads, POST creates, PUT/PATCH change, DELETE removes: a color per kind, for scanning. */
const methodTone = (method: HttpClientMethod) =>
  method === "GET"
    ? "text-success-foreground"
    : method === "POST"
      ? "text-info-foreground"
      : method === "PUT" || method === "PATCH"
        ? "text-warning-foreground"
        : method === "DELETE"
          ? "text-destructive-foreground"
          : "text-muted-foreground";

/** Starts a new thread with the agent's briefing; the draft is not sent until the user sends it. */
function AgentRow(props: {
  environmentId: EnvironmentId;
  projectId: ProjectId;
  agent: WorkspaceAgent;
}) {
  const openAgentThread = useOpenAgentThread();
  return (
    <button
      type="button"
      onClick={() => void openAgentThread(props.environmentId, props.projectId, props.agent)}
      className="flex items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent [&_svg]:mt-0.5 [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
    >
      <BotIcon />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{props.agent.name}</span>
        {props.agent.description !== "" ? (
          <span className="line-clamp-2 text-muted-foreground text-xs">
            {props.agent.description}
          </span>
        ) : null}
      </span>
    </button>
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
  apiUrls: ReadonlyArray<WorkspaceApiUrl>;
}) {
  const gt = useGT();
  const { environmentId } = props;
  const send = useAtomCommand(serverEnvironment.httpClientSend);
  const tokenKey = `${props.projectId}:${props.envName}:${props.repo.name}`;
  const ranked = rankApiUrls(props.repo.name, props.apiUrls);
  const suggestions = ranked.urls;
  const [baseUrl, setBaseUrl] = useState(() =>
    initialBaseUrl({
      stored: readBaseUrl(tokenKey),
      envName: props.envName,
      localUrl: props.repo.localUrl,
      suggestions,
      preferred: ranked.preferred,
    }),
  );
  const [token, setToken] = useState(() => readStoredToken(tokenKey));
  const [login, setLogin] = useState<ApiLogin | null>(() => readApiLogin(tokenKey));
  // The login form being edited; null while it is closed.
  const [loginDraft, setLoginDraft] = useState<ApiLogin | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [endpoints, setEndpoints] = useState<ReadonlyArray<ApiEndpoint> | null>(null);
  const [specText, setSpecText] = useState<string | null>(null);
  const [specError, setSpecError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [mode, setMode] = useState<"test" | "contract">("test");
  // `METHOD /path/{param}` of the route last picked, as the OpenAPI document writes it.
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const [method, setMethod] = useState<HttpClientMethod>("GET");
  const [path, setPath] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<HttpClientSendResult | null>(null);
  // What produced `result`; the form may have changed since.
  const [sent, setSent] = useState<{
    readonly method: HttpClientMethod;
    readonly path: string;
    readonly body: string;
    readonly baseUrl: string;
    readonly sentToken: boolean;
  } | null>(null);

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
      setSpecText(response.value.body);
      setEndpoints(parseOpenApi(response.value.body));
    });
    return () => {
      cancelled = true;
    };
  }, [environmentId, send, specRequest, offlineMessage]);

  const pick = (endpoint: ApiEndpoint) => {
    setPickedKey(operationKey(endpoint));
    setMethod(endpoint.method);
    setPath(fillPath(endpoint.path));
    setBody(endpoint.bodyExample);
    setResult(null);
  };

  const loginFailedMessage = gt`Login failed`;
  const noTokenMessage = gt`The login answered, but no token was found in its response.`;

  /** Logs in with `config` and returns the new token, or null after showing why it failed. */
  const logIn = async (config: ApiLogin): Promise<string | null> => {
    if (baseUrl.trim() === "") return null;
    setLoggingIn(true);
    setLoginError(null);
    const response = await send({
      environmentId,
      input: {
        request: {
          method: "POST",
          url: `${baseUrl.replace(/\/+$/, "")}${config.path}`,
          headers: [{ name: "Content-Type", value: "application/json", enabled: true }],
          body: config.body,
        },
      },
    });
    setLoggingIn(false);
    if (response._tag !== "Success" || response.value._tag === "Failed") {
      setLoginError(loginFailedMessage);
      return null;
    }
    if (response.value.status >= 400) {
      const status = response.value.status;
      setLoginError(gt`Login failed: HTTP ${{ status }}`);
      return null;
    }
    const found = extractToken(response.value.body);
    if (found === null) {
      setLoginError(noTokenMessage);
      return null;
    }
    setToken(found);
    writeStoredToken(tokenKey, found);
    return found;
  };

  const openLoginForm = () => {
    const detected = findLoginEndpoint(endpoints ?? []);
    setLoginError(null);
    setLoginDraft(
      login ?? {
        path: detected?.path ?? "/auth/login",
        body: detected?.bodyExample || '{\n  "email": "",\n  "password": ""\n}',
      },
    );
  };

  const saveLoginAndLogIn = async () => {
    if (loginDraft === null) return;
    setLogin(loginDraft);
    writeApiLogin(tokenKey, loginDraft);
    if ((await logIn(loginDraft)) !== null) setLoginDraft(null);
  };

  const run = async () => {
    if (baseUrl.trim() === "" || path === "" || sending) return;
    setSending(true);
    const first = await sendRequest(token);
    // An expired token: log in again with the saved login and send once more.
    if (first._tag === "Success" && first.value._tag !== "Failed" && first.value.status === 401) {
      const fresh = login === null ? null : await logIn(login);
      if (fresh !== null) {
        finish(await sendRequest(fresh), fresh);
        return;
      }
    }
    finish(first, token);
  };

  const finish = (response: Awaited<ReturnType<typeof sendRequest>>, usedToken: string) => {
    setSending(false);
    setSent({ method, path, body, baseUrl, sentToken: usedToken.trim() !== "" });
    setResult(
      response._tag === "Success"
        ? response.value
        : { _tag: "Failed", message: gt`The server could not send this request.`, timedOut: false },
    );
  };

  const sendRequest = (token: string) => {
    const headers = [
      { name: "Content-Type", value: "application/json", enabled: body.trim() !== "" },
      {
        name: "Authorization",
        value: /^bearer\s/i.test(token.trim()) ? token.trim() : `Bearer ${token.trim()}`,
        enabled: token.trim() !== "",
      },
    ];
    return send({
      environmentId,
      input: {
        request: { method, url: `${baseUrl.replace(/\/+$/, "")}${path}`, headers, body },
      },
    });
  };

  const contract = specText === null ? null : parseContract(specText);
  const needle = filter.trim().toLowerCase();
  const visible = (endpoints ?? []).filter(
    (endpoint) =>
      needle === "" ||
      endpoint.path.toLowerCase().includes(needle) ||
      endpoint.summary.toLowerCase().includes(needle) ||
      endpoint.tag.toLowerCase().includes(needle),
  );

  return (
    <div className="flex min-h-0 flex-1 max-md:flex-col">
      <div className="flex min-h-0 shrink-0 flex-col max-md:max-h-[45%] max-md:border-b md:w-72 md:border-r">
        <div className="flex flex-col gap-1.5 border-b p-2">
          <div className="flex items-center gap-1.5">
            <Input
              size="sm"
              value={baseUrl}
              list={suggestions.length > 0 ? `api-urls-${props.repo.name}` : undefined}
              placeholder={gt`Base URL of this environment`}
              aria-label={gt`Base URL`}
              onChange={(event) => {
                setBaseUrl(event.target.value);
                writeBaseUrl(tokenKey, event.target.value);
              }}
            />
            {suggestions.length > 0 ? (
              <datalist id={`api-urls-${props.repo.name}`}>
                {suggestions.map((url) => (
                  <option key={url} value={url} />
                ))}
              </datalist>
            ) : null}
            <Button size="icon-xs" variant="ghost" aria-label={gt`Load routes`} onClick={loadSpec}>
              <RefreshCwIcon />
            </Button>
          </div>
          <div className="flex items-center gap-1.5">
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
            <Button
              size="xs"
              variant="outline"
              disabled={loggingIn || baseUrl.trim() === ""}
              onClick={() => (login === null ? openLoginForm() : void logIn(login))}
            >
              {loggingIn ? <Spinner /> : <KeyRoundIcon />}
              <T>Log in</T>
            </Button>
            {login !== null ? (
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={gt`Edit login`}
                onClick={openLoginForm}
              >
                <SettingsIcon />
              </Button>
            ) : null}
          </div>
          {loginDraft !== null ? (
            <form
              className="flex flex-col gap-1.5 rounded-md border p-2"
              onSubmit={(event) => {
                event.preventDefault();
                void saveLoginAndLogIn();
              }}
            >
              <span className="text-muted-foreground text-xs">
                <T>
                  Kov sends this body to the login route and keeps the token it returns. It is saved
                  on this machine only, and resent by itself when a request answers 401.
                </T>
              </span>
              <Input
                size="sm"
                value={loginDraft.path}
                aria-label={gt`Login route`}
                onChange={(event) => setLoginDraft({ ...loginDraft, path: event.target.value })}
              />
              <Textarea
                size="sm"
                rows={4}
                value={loginDraft.body}
                aria-label={gt`Login body`}
                onChange={(event) => setLoginDraft({ ...loginDraft, body: event.target.value })}
              />
              <div className="flex items-center gap-1.5">
                <Button size="xs" type="submit" disabled={loggingIn}>
                  <T>Save and log in</T>
                </Button>
                <Button size="xs" variant="ghost" onClick={() => setLoginDraft(null)}>
                  <T>Cancel</T>
                </Button>
                {login !== null ? (
                  <Button
                    size="xs"
                    variant="ghost"
                    className="ml-auto"
                    onClick={() => {
                      setLogin(null);
                      writeApiLogin(tokenKey, null);
                      setLoginDraft(null);
                    }}
                  >
                    <T>Forget login</T>
                  </Button>
                ) : null}
              </div>
            </form>
          ) : null}
          {loginError !== null ? (
            <span className="text-destructive-foreground text-xs">{loginError}</span>
          ) : null}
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
              {visible.map((endpoint, index) => (
                <li key={`${endpoint.method} ${endpoint.path}`}>
                  {endpoint.tag !== "" && endpoint.tag !== visible[index - 1]?.tag ? (
                    <span className="block px-2 pt-2 pb-0.5 font-medium text-muted-foreground text-xs uppercase tracking-wide">
                      {endpoint.tag}
                    </span>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => pick(endpoint)}
                    className={cn(
                      "flex w-full flex-col rounded-md px-2 py-1 text-left hover:bg-accent",
                      pickedKey === operationKey(endpoint) && "bg-accent",
                    )}
                  >
                    <span className="flex items-center gap-2 text-sm">
                      <span
                        className={cn(
                          "w-12 shrink-0 font-mono text-2xs",
                          methodTone(endpoint.method),
                        )}
                      >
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
        <div className="flex shrink-0 items-center border-b px-2 py-1">
          <ToggleGroup
            aria-label={gt`Mode`}
            value={[mode]}
            onValueChange={(next) => {
              const value = next[0];
              if (value === "test" || value === "contract") setMode(value);
            }}
          >
            <Toggle value="test">
              <SendIcon />
              <T>Test</T>
            </Toggle>
            <Toggle value="contract">
              <FileTextIcon />
              <T>Contract</T>
            </Toggle>
          </ToggleGroup>
        </div>
        {mode === "contract" ? (
          contract === null || specText === null ? (
            <p className="m-auto p-6 text-center text-muted-foreground text-sm">
              {specError ?? <T>The contract appears once the API's routes load.</T>}
            </p>
          ) : (
            <ApiContractView
              environmentId={environmentId}
              projectId={props.projectId}
              repoName={props.repo.name}
              baseUrl={baseUrl}
              rawSpec={specText}
              contract={contract}
              operations={filterOperations(contract.operations, filter)}
              selected={
                contract.operations.find((operation) => operationKey(operation) === pickedKey) ??
                null
              }
            />
          )
        ) : (
          <>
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
            {result !== null && sent !== null && !sending ? (
              <div className="flex shrink-0 justify-end border-b px-2 py-1">
                <AskAiButton
                  environmentId={environmentId}
                  projectId={props.projectId}
                  prompt={() =>
                    httpResponsePrompt({
                      envName: props.envName,
                      repo: props.repo.name,
                      baseUrl: sent.baseUrl,
                      method: sent.method,
                      path: sent.path,
                      requestBody: sent.body,
                      sentToken: sent.sentToken,
                      result,
                    })
                  }
                >
                  <T>Ask AI about this response</T>
                </AskAiButton>
              </div>
            ) : null}
            <HttpClientResponse
              result={result}
              tab="body"
              onTabChange={() => undefined}
              sending={sending}
            />
          </>
        )}
      </div>
    </div>
  );
}
