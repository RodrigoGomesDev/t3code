import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { MessageSquarePlusIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useNewThreadHandler } from "~/hooks/useHandleNewThread";

import { toastManager } from "../ui/toast";
import { Button } from "../ui/button";

/**
 * Opens a new thread draft in the project with `prompt()` in the composer. It never sends: the
 * user reads what goes to the agent first.
 */
export function AskAiButton(props: {
  environmentId: EnvironmentId;
  projectId: ProjectId;
  prompt: () => string;
  disabled?: boolean;
  children?: ReactNode;
}) {
  const gt = useGT();
  const handleNewThread = useNewThreadHandler();
  const failedMessage = gt`Kov could not open a new thread.`;
  const open = () => {
    void handleNewThread(scopeProjectRef(props.environmentId, props.projectId), {
      prompt: props.prompt(),
    }).catch(() => toastManager.add({ type: "error", title: failedMessage }));
  };
  return (
    <Button
      size="xs"
      variant="outline"
      disabled={props.disabled}
      title={gt`Opens a new thread with this as a draft. Nothing is sent until you send it.`}
      onClick={open}
    >
      <MessageSquarePlusIcon />
      {props.children ?? <T>Ask AI</T>}
    </Button>
  );
}
