const AGENT_THREAD_PREFIX = "kov:agent-thread:";

/** One conversation per agent and project, so an area is always the same chat. */
export const agentThreadKey = (environmentId: string, projectId: string, agentId: string) =>
  `${AGENT_THREAD_PREFIX}${environmentId}:${projectId}:${agentId}`;

/** The map is a per-viewer convenience; blocked storage reads as "no chat yet". */
export const readAgentThreadId = (key: string): string | null => {
  try {
    const value = globalThis.localStorage?.getItem(key) ?? null;
    return value === null || value.trim() === "" ? null : value;
  } catch {
    return null;
  }
};

export const writeAgentThreadId = (key: string, threadId: string | null) => {
  try {
    if (threadId === null) globalThis.localStorage?.removeItem(key);
    else globalThis.localStorage?.setItem(key, threadId);
  } catch {
    // Storage can be blocked; the next click then starts a new chat.
  }
};

export interface AgentThreadShell {
  readonly title: string;
  readonly archivedAt: string | null;
  readonly titleRegeneration?: unknown;
}

export type AgentThreadPlan =
  | { readonly kind: "open"; readonly threadId: string; readonly rename: boolean }
  | { readonly kind: "create" };

/**
 * Reopen the agent's chat while it still exists and is not archived. A chat that was never
 * sent has no shell yet, so it starts over. Its title follows the agent's name once the
 * automatic title is done, so the sidebar names the area.
 */
export const planAgentThread = (
  agentName: string,
  threadId: string | null,
  shell: AgentThreadShell | null,
): AgentThreadPlan => {
  if (threadId === null || shell === null || shell.archivedAt !== null) return { kind: "create" };
  const rename = shell.title !== agentName && shell.titleRegeneration == null;
  return { kind: "open", threadId, rename };
};
