import type { EnvironmentId, ProjectId, WorkspaceAgent } from "@t3tools/contracts";
import { BotIcon, ChevronDownIcon, WrenchIcon } from "lucide-react";
import { T, useGT } from "gt-react";
import { useEffect, useState, useSyncExternalStore } from "react";

import { cn } from "~/lib/utils";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import { useOpenAgentThread } from "../companyTools/useOpenAgentThread";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "../ui/sidebar";

export interface SidebarAreaProject {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly name: string;
}

interface ProjectAgents {
  readonly project: SidebarAreaProject;
  readonly agents: ReadonlyArray<WorkspaceAgent>;
}

const OPEN_KEY = "kov:sidebar-areas-open";

// Agents change only when someone edits `.kov/agents`; read each project once, and again when the
// window comes back to the front, so a new briefing shows without restarting.
const agentsByProject = new Map<string, ReadonlyArray<WorkspaceAgent>>();
const pending = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;

const notify = () => {
  version += 1;
  for (const listener of listeners) listener();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const getVersion = () => version;

const projectKey = (project: SidebarAreaProject) => `${project.environmentId}:${project.projectId}`;

const readOpen = () => {
  try {
    return globalThis.localStorage?.getItem(OPEN_KEY) !== "false";
  } catch {
    return true;
  }
};

const writeOpen = (open: boolean) => {
  try {
    globalThis.localStorage?.setItem(OPEN_KEY, open ? "true" : "false");
  } catch {
    // Storage can be blocked; the section then opens again next time.
  }
};

/**
 * One fixed chat per area: the agents a company keeps in `.kov/agents` sit on top of the
 * sidebar, and a click continues that agent's conversation instead of starting a new one.
 */
export function SidebarAreas(props: {
  projects: ReadonlyArray<SidebarAreaProject>;
  onOpenTools: () => void;
  toolsShortcutLabel: string | null;
}) {
  const gt = useGT();
  const discover = useAtomCommand(serverEnvironment.workspaceToolsDiscover);
  const openAgentThread = useOpenAgentThread();
  const { isMobile, setOpenMobile } = useSidebar();
  const [open, setOpen] = useState(readOpen);
  // Every mounted list re-renders when any project's agents arrive, not only the one that asked.
  useSyncExternalStore(subscribe, getVersion);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads each project's agent list from the server; the cache skips projects already read, and focus reads them again.
  useEffect(() => {
    const load = (force: boolean) => {
      for (const project of props.projects) {
        const key = projectKey(project);
        if (pending.has(key) || (!force && agentsByProject.has(key))) continue;
        pending.add(key);
        void discover({
          environmentId: project.environmentId,
          input: { projectId: project.projectId },
        })
          .then((response) => {
            // A failed read keeps what was shown and tries again on the next focus.
            if (response._tag !== "Success") return;
            agentsByProject.set(key, response.value.agents ?? []);
            notify();
          })
          .finally(() => {
            pending.delete(key);
          });
      }
    };
    load(false);
    const onFocus = () => load(true);
    globalThis.addEventListener?.("focus", onFocus);
    return () => globalThis.removeEventListener?.("focus", onFocus);
  }, [props.projects, discover]);

  const groups: ProjectAgents[] = props.projects
    .map((project) => ({ project, agents: agentsByProject.get(projectKey(project)) ?? [] }))
    .filter((group) => group.agents.length > 0);
  const showProjectNames = groups.length > 1;

  return (
    <div className="flex flex-col gap-0.5 px-2 pb-2" data-testid="sidebar-areas">
      {/* Named, at the top: the Tools page used to hide behind a footer icon. */}
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton
            size="sm"
            onClick={() => {
              if (isMobile) setOpenMobile(false);
              props.onOpenTools();
            }}
          >
            <WrenchIcon />
            <span className="flex-1 truncate">
              <T>Tools: APIs, databases and access</T>
            </span>
            {props.toolsShortcutLabel ? (
              <span className="text-sidebar-foreground/60 text-xs">{props.toolsShortcutLabel}</span>
            ) : null}
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
      {groups.length === 0 ? null : (
        <>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => {
              setOpen(!open);
              writeOpen(!open);
            }}
            className="flex h-6 items-center gap-1 rounded-md px-2 text-left font-medium text-sidebar-foreground/80 text-xs hover:text-sidebar-foreground"
          >
            <span className="flex-1">
              <T>Areas</T>
            </span>
            <ChevronDownIcon aria-hidden className={cn("size-3.5", !open && "-rotate-90")} />
          </button>
          {open
            ? groups.map((group) => (
                <div key={projectKey(group.project)} className="flex flex-col">
                  {showProjectNames ? (
                    <span className="truncate px-2 pt-1 text-2xs text-sidebar-foreground/60">
                      {group.project.name}
                    </span>
                  ) : null}
                  <SidebarMenu>
                    {group.agents.map((agent) => (
                      <SidebarMenuItem key={agent.id}>
                        <SidebarMenuButton
                          size="sm"
                          aria-label={gt`Open the ${{ name: agent.name }} chat`}
                          onClick={() => {
                            if (isMobile) setOpenMobile(false);
                            void openAgentThread(
                              group.project.environmentId,
                              group.project.projectId,
                              agent,
                            );
                          }}
                        >
                          <BotIcon />
                          <span className="truncate">{agent.name}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    ))}
                  </SidebarMenu>
                </div>
              ))
            : null}
        </>
      )}
    </div>
  );
}
