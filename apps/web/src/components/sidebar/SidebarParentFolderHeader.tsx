import { ChevronDownIcon } from "lucide-react";
import { memo } from "react";

import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";

/**
 * Heads the project folders that live in one parent folder on disk, such as a company folder
 * holding its repos. Closing it hides those projects, so only the work in hand stays listed.
 */
export const SidebarParentFolderHeader = memo(function SidebarParentFolderHeader(props: {
  parentKey: string;
  label: string;
  collapsed: boolean;
  projectCount: number;
  onToggle: (parentKey: string) => void;
}) {
  return (
    <li data-testid="sidebar-parent-folder" className="mt-4 list-none first:mt-0">
      <button
        type="button"
        data-sidebar-row={`parent:${props.parentKey}`}
        aria-expanded={!props.collapsed}
        onClick={() => props.onToggle(props.parentKey)}
        className="flex h-7 w-full cursor-pointer items-center gap-1.5 rounded-(--control-radius) px-(--sidebar-row-content-inset) text-left text-xs font-semibold uppercase tracking-wide text-sidebar-muted-foreground outline-none hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <ChevronDownIcon
          aria-hidden
          className={cn("size-3 shrink-0 transition-transform", props.collapsed && "-rotate-90")}
        />
        <span className="min-w-0 flex-1 truncate" dir={textDirection(props.label)}>
          {props.label}
        </span>
        {props.collapsed ? (
          <span className="tabular-nums font-normal">{props.projectCount}</span>
        ) : null}
      </button>
    </li>
  );
});
