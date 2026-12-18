import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type {
  EnvironmentId,
  ProjectId,
  WorkspaceDatabase,
  WorkspaceDiscovery,
  WorkspaceRepo,
} from "@t3tools/contracts";
import { part, plural, T, useGT } from "gt-react";
import {
  BotIcon,
  DatabaseIcon,
  FileCodeIcon,
  LockIcon,
  MessageSquarePlusIcon,
  SendIcon,
  ServerIcon,
  UsersIcon,
} from "lucide-react";

import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { AccountsPanel } from "../accounts/AccountsPanel";
import { cn } from "~/lib/utils";

import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { ScrollArea } from "../ui/scroll-area";
import {
  hasApiDocs,
  overviewShortcuts,
  sortReposForOverview,
  summarizeEnvironments,
} from "./companyOverview.logic";
import { repoLabel } from "./companyTools.logic";
import { useOpenAgentThread } from "./useOpenAgentThread";

/**
 * What the company has, on one screen: its area chats, the environments and what each
 * connects to, its repos, and the actions used every day.
 */
export function CompanyOverview(props: {
  environmentId: EnvironmentId;
  projectId: ProjectId;
  discovery: WorkspaceDiscovery;
  envName: string | null;
  onPickEnvironment: (name: string) => void;
  onOpenApi: (repo: WorkspaceRepo) => void;
  onOpenDatabase: (database: WorkspaceDatabase) => void;
  onOpenAccess: () => void;
}) {
  const gt = useGT();
  const { discovery, environmentId, projectId } = props;
  const openAgentThread = useOpenAgentThread();
  const handleNewThread = useNewThreadHandler();
  const agents = discovery.agents ?? [];
  const environments = summarizeEnvironments(discovery.environments);
  const environment = discovery.environments.find((item) => item.name === props.envName) ?? null;
  const shortcuts = overviewShortcuts(discovery, environment);
  const repos = sortReposForOverview(discovery.repos);

  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="mx-auto flex max-w-4xl flex-col gap-6 p-6">
        <section className="flex flex-col gap-2">
          <SectionTitle>
            <T>Shortcuts</T>
          </SectionTitle>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={shortcuts.firstApi === null}
              onClick={() => {
                if (shortcuts.firstApi !== null) props.onOpenApi(shortcuts.firstApi);
              }}
            >
              <SendIcon />
              <T>Test an API</T>
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={shortcuts.firstDatabase === null}
              onClick={() => {
                if (shortcuts.firstDatabase !== null) props.onOpenDatabase(shortcuts.firstDatabase);
              }}
            >
              <DatabaseIcon />
              <T>Query a database</T>
            </Button>
            <Button size="sm" variant="outline" onClick={props.onOpenAccess}>
              <UsersIcon />
              <T>Users and permissions</T>
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void handleNewThread(scopeProjectRef(environmentId, projectId))}
            >
              <MessageSquarePlusIcon />
              <T>New thread in this project</T>
            </Button>
          </div>
        </section>

        <section className="flex flex-col gap-2">
          <SectionTitle>
            <T>Accounts</T>
          </SectionTitle>
          <AccountsPanel environmentId={environmentId} projectId={projectId} projectName={null} />
        </section>

        <section className="flex flex-col gap-2">
          <SectionTitle>
            <T>Areas</T>
          </SectionTitle>
          {agents.length === 0 ? (
            <T>
              <p className="text-muted-foreground text-xs">
                No area chats yet. Add a briefing in <code>.kov/agents/&lt;area&gt;.md</code> and
                each one becomes a chat you can always come back to.
              </p>
            </T>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {agents.map((agent) => (
                <button
                  key={agent.id}
                  type="button"
                  onClick={() => void openAgentThread(environmentId, projectId, agent)}
                  className="flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left hover:bg-accent"
                >
                  <BotIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate font-medium text-sm">{agent.name}</span>
                    {agent.description !== "" ? (
                      <span className="line-clamp-2 text-muted-foreground text-xs">
                        {agent.description}
                      </span>
                    ) : null}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="flex flex-col gap-2">
          <SectionTitle>
            <T>Environments</T>
          </SectionTitle>
          {environments.length === 0 ? (
            <p className="text-muted-foreground text-xs">
              <T>No environment found in the repos' .env files.</T>
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {environments.map((item) => {
                const databaseCount = item.databaseCount;
                const apiUrlCount = item.apiUrlCount;
                return (
                  <button
                    key={item.name}
                    type="button"
                    aria-pressed={item.name === props.envName}
                    onClick={() => props.onPickEnvironment(item.name)}
                    className={cn(
                      "flex flex-col gap-1 rounded-lg border px-3 py-2.5 text-left hover:bg-accent",
                      item.name === props.envName && "border-primary bg-accent",
                    )}
                  >
                    <span className="flex items-center gap-1.5 font-medium text-sm">
                      {item.readOnly ? <LockIcon className="size-3.5" /> : null}
                      {item.name}
                      {item.readOnly ? (
                        <Badge size="sm" variant="warning">
                          <T>read-only</T>
                        </Badge>
                      ) : null}
                    </span>
                    <span className="text-muted-foreground text-xs">
                      {gt`${plural(
                        { count: databaseCount },
                        {
                          one: part`${{ count: databaseCount }} database`,
                          other: part`${{ count: databaseCount }} databases`,
                        },
                      )}`}
                      {" · "}
                      {gt`${plural(
                        { count: apiUrlCount },
                        {
                          one: part`${{ count: apiUrlCount }} API address`,
                          other: part`${{ count: apiUrlCount }} API addresses`,
                        },
                      )}`}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="flex flex-col gap-2">
          <SectionTitle>
            <T>Repos</T>
          </SectionTitle>
          {repos.length === 0 ? (
            <p className="text-muted-foreground text-xs">
              <T>No repo found in this project's folder.</T>
            </p>
          ) : (
            <div className="flex flex-col divide-y rounded-lg border">
              {repos.map((repo) => {
                const openable = hasApiDocs(repo);
                const content = (
                  <>
                    {openable ? (
                      <ServerIcon className="size-3.5 shrink-0 text-muted-foreground" />
                    ) : (
                      <FileCodeIcon className="size-3.5 shrink-0 text-muted-foreground" />
                    )}
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-medium">
                        {repoLabel(discovery.labels, repo.name) ?? repo.name}
                      </span>
                      {repoLabel(discovery.labels, repo.name) !== null ? (
                        <span className="truncate text-muted-foreground text-xs">{repo.name}</span>
                      ) : null}
                    </span>
                    <span className="shrink-0 text-muted-foreground text-xs">{repo.kind}</span>
                    {repo.localUrl !== null ? (
                      <span className="shrink-0 truncate font-mono text-muted-foreground text-xs max-sm:hidden">
                        {repo.localUrl}
                      </span>
                    ) : null}
                    {openable ? (
                      <Badge size="sm" variant="info">
                        <T>API contract</T>
                      </Badge>
                    ) : null}
                  </>
                );
                return openable ? (
                  <button
                    key={repo.name}
                    type="button"
                    onClick={() => props.onOpenApi(repo)}
                    className="flex items-center gap-2 px-3 py-2 text-left text-sm hover:bg-accent"
                  >
                    {content}
                  </button>
                ) : (
                  <div key={repo.name} className="flex items-center gap-2 px-3 py-2 text-sm">
                    {content}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </ScrollArea>
  );
}

function SectionTitle(props: { children: React.ReactNode }) {
  return (
    <h2 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
      {props.children}
    </h2>
  );
}
