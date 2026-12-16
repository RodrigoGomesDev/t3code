import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { type EnvironmentId, type ProjectId, ThreadId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";

import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { readThreadShell } from "~/state/entities";
import { threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";

import { buildThreadRouteParams } from "../../threadRoutes";
import { toastManager } from "../ui/toast";
import {
  agentThreadKey,
  planAgentThread,
  readAgentThreadId,
  writeAgentThreadId,
} from "./agentThreads.logic";
import { agentStartPrompt } from "./askAi.logic";

export interface OpenableAgent {
  readonly id: string;
  readonly name: string;
  readonly path: string;
}

/** Opens the agent's own chat in the project, starting it the first time. */
export function useOpenAgentThread() {
  const gt = useGT();
  const navigate = useNavigate();
  const handleNewThread = useNewThreadHandler();
  const updateThreadMetadata = useOrchestrationCommand(threadEnvironment.updateMetadata, {
    reportFailure: false,
  });
  const failedMessage = gt`Kov could not open this agent's chat.`;

  return async (environmentId: EnvironmentId, projectId: ProjectId, agent: OpenableAgent) => {
    const key = agentThreadKey(environmentId, projectId, agent.id);
    const savedId = readAgentThreadId(key);
    const shell =
      savedId === null
        ? null
        : readThreadShell(scopeThreadRef(environmentId, ThreadId.make(savedId)));
    const plan = planAgentThread(agent.name, savedId, shell);
    try {
      if (plan.kind === "open") {
        const threadRef = scopeThreadRef(environmentId, ThreadId.make(plan.threadId));
        if (plan.rename) {
          void updateThreadMetadata({
            environmentId,
            input: { threadId: threadRef.threadId, title: agent.name },
          });
        }
        await navigate({
          to: "/$environmentId/$threadId",
          params: buildThreadRouteParams(threadRef),
        });
        return;
      }
      const created = await handleNewThread(scopeProjectRef(environmentId, projectId), {
        prompt: agentStartPrompt(agent),
      });
      if (created !== null) writeAgentThreadId(key, created.threadId);
    } catch {
      toastManager.add({ type: "error", title: failedMessage });
    }
  };
}
