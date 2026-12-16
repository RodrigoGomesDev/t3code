import { FolderTreeIcon, XIcon } from "lucide-react";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { updateClientSettings } from "../../hooks/useSettings";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

const DISMISSED_KEY = "kov:sidebar-organize-hint-dismissed";

const readDismissed = () => {
  try {
    return globalThis.localStorage?.getItem(DISMISSED_KEY) === "true";
  } catch {
    return false;
  }
};

/**
 * The flat list mixes every project's chats. This offers the folder layout once, in place,
 * because the switch lives in Labs where nobody looks; dismissing it hides it for good.
 */
export function SidebarOrganizeHint() {
  const gt = useGT();
  const [dismissed, setDismissed] = useState(readDismissed);
  if (dismissed) return null;
  const dismiss = () => {
    setDismissed(true);
    try {
      globalThis.localStorage?.setItem(DISMISSED_KEY, "true");
    } catch {
      // Storage can be blocked; the hint then shows again next time.
    }
  };
  return (
    <div
      data-testid="sidebar-organize-hint"
      className="mx-2 mb-2 flex items-start gap-2 rounded-lg border border-sidebar-border p-2 text-xs text-sidebar-foreground/80"
    >
      <FolderTreeIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p>
          <T>
            Group chats by project: each project becomes a folder with its recent chats, and
            projects sit under the folder that holds them.
          </T>
        </p>
        <Button
          size="xs"
          variant="outline"
          className="self-start"
          onClick={() => {
            updateClientSettings({ boringSidebarEnabled: true });
            dismiss();
          }}
        >
          <T>Group by project</T>
        </Button>
      </div>
      <SharedTooltipTrigger
        render={
          <Button size="icon-xs" variant="ghost-muted" aria-label={gt`Dismiss`} onClick={dismiss} />
        }
        label={gt`Dismiss`}
      >
        <XIcon aria-hidden />
      </SharedTooltipTrigger>
    </div>
  );
}
