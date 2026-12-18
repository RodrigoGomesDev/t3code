import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import {
  DatabaseIcon,
  FileCodeIcon,
  GitCompareIcon,
  GlobeIcon,
  UserRoundCogIcon,
  WrenchIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useGT } from "gt-react";

import { cn } from "~/lib/utils";

import { AccountsContent, useAccountsOverview } from "../accounts/AccountsPanel";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export interface ThreadQuickActionsProps {
  /** Shows or hides the file explorer beside the chat; the project remembers the choice. */
  readonly onToggleFiles: () => void;
  readonly filesOpen: boolean;
  readonly filesShortcutLabel: string | null;
  readonly onOpenDiff: (() => void) | null;
  readonly onOpenHttp: () => void;
  readonly onOpenDatabase: () => void;
  readonly onOpenTools: () => void;
  readonly diffShortcutLabel: string | null;
  readonly toolsShortcutLabel: string | null;
  /**
   * With the right panel closed its toggles sit over the header's end, so the bar leaves room
   * for them. With it open the chat column is narrow: icons only, beside the details toggle.
   */
  readonly rightPanelOpen: boolean;
  /** The thread's project, for its accounts switcher. */
  readonly project: {
    readonly environmentId: EnvironmentId;
    readonly projectId: ProjectId;
    readonly name: string | null;
  };
}

function QuickAction(props: {
  icon: ReactNode;
  label: string;
  hint: string;
  shortcut: string | null;
  compact: boolean;
  onClick: () => void;
  /** A toggle's state; plain actions leave it out. */
  pressed?: boolean;
}) {
  return (
    <SharedTooltipTrigger
      side="bottom"
      render={
        <Button
          aria-label={props.label}
          className="shrink-0"
          size="compact"
          variant="ghost-muted"
          onClick={props.onClick}
          {...(props.pressed === undefined
            ? {}
            : {
                "aria-pressed": props.pressed,
                ...(props.pressed ? { "data-pressed": "" } : {}),
              })}
        />
      }
      label={props.shortcut ? `${props.hint} (${props.shortcut})` : props.hint}
    >
      {props.icon}
      {/* The label hides on narrow windows; the icon and tooltip stay. */}
      <span className={props.compact ? "sr-only" : "max-xl:hidden"}>{props.label}</span>
    </SharedTooltipTrigger>
  );
}

/** Read only while the popover is open: checking runs the account CLIs on the server. */
function AccountsPopupContent(props: ThreadQuickActionsProps["project"]) {
  const query = useAccountsOverview(props.environmentId, props.projectId);
  return (
    <AccountsContent
      environmentId={props.environmentId}
      overview={query.data}
      isPending={query.isPending}
      error={query.error}
      onRefresh={query.refresh}
      projectName={props.name}
    />
  );
}

/**
 * One click from any chat to the project's accounts: web links open in the company's Chrome
 * profile, and the CLI accounts its terminals and agents get show their status.
 */
function AccountsQuickAction(props: {
  project: ThreadQuickActionsProps["project"];
  compact: boolean;
}) {
  const gt = useGT();
  const label = gt({ context: "thread header button" })`Accounts`;
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            aria-label={gt`This project's accounts`}
            className="shrink-0"
            size="compact"
            variant="ghost-muted"
          />
        }
      >
        <UserRoundCogIcon />
        <span className={props.compact ? "sr-only" : "max-xl:hidden"}>{label}</span>
      </PopoverTrigger>
      <PopoverPopup width="lg" align="end">
        <AccountsPopupContent {...props.project} />
      </PopoverPopup>
    </Popover>
  );
}

/**
 * The everyday panels, named, in the thread header: no need to know the right panel's "+"
 * to find files, the diff, the HTTP client, the database or the Tools page.
 */
export function ThreadQuickActions(props: ThreadQuickActionsProps) {
  const gt = useGT();
  return (
    <div
      role="toolbar"
      aria-label={gt`Quick panels`}
      className={cn(
        "flex shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag] max-sm:hidden",
        props.rightPanelOpen ? "me-8" : "me-32",
      )}
    >
      <QuickAction
        icon={<FileCodeIcon />}
        label={gt({ context: "thread header button" })`Files`}
        hint={
          props.filesOpen
            ? gt`Hide the project's files`
            : gt`Keep the project's files open beside the chat`
        }
        shortcut={props.filesShortcutLabel}
        compact={props.rightPanelOpen}
        onClick={props.onToggleFiles}
        pressed={props.filesOpen}
      />
      {props.onOpenDiff ? (
        <QuickAction
          icon={<GitCompareIcon />}
          label={gt({ context: "thread header button" })`Diff`}
          hint={gt`See what changed`}
          shortcut={props.diffShortcutLabel}
          compact={props.rightPanelOpen}
          onClick={props.onOpenDiff}
        />
      ) : null}
      <QuickAction
        icon={<GlobeIcon />}
        label={gt({ context: "thread header button" })`HTTP`}
        hint={gt`Test an API request`}
        shortcut={null}
        compact={props.rightPanelOpen}
        onClick={props.onOpenHttp}
      />
      <QuickAction
        icon={<DatabaseIcon />}
        label={gt({ context: "thread header button" })`Database`}
        hint={gt`Query a database`}
        shortcut={null}
        compact={props.rightPanelOpen}
        onClick={props.onOpenDatabase}
      />
      <QuickAction
        icon={<WrenchIcon />}
        label={gt({ context: "thread header button" })`Tools`}
        hint={gt`Tools for this project: APIs, databases, access and contracts`}
        shortcut={props.toolsShortcutLabel}
        compact={props.rightPanelOpen}
        onClick={props.onOpenTools}
      />
      <AccountsQuickAction project={props.project} compact={props.rightPanelOpen} />
    </div>
  );
}
