import type { DatabaseTable } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { Columns3Icon, CodeIcon, Table2Icon } from "lucide-react";
import { useRef, useState } from "react";

import { cn } from "~/lib/utils";

import { Textarea } from "../ui/textarea";
import {
  applySqlCompletion,
  type SqlCompletion,
  type SqlCompletionItem,
  sqlCompletions,
} from "./sqlCompletion.logic";

const KIND_ICON = { table: Table2Icon, column: Columns3Icon, keyword: CodeIcon } as const;

/**
 * The SQL textarea with suggestions from the loaded schema: tables after FROM/JOIN, the
 * referenced tables' columns (also after `alias.`), and keywords. No model, no tokens.
 * Tab or Enter accepts, arrows move, Esc closes, Ctrl+Space opens; Cmd/Ctrl+Enter runs.
 */
export function SqlEditor(props: {
  value: string;
  onChange: (sql: string) => void;
  tables: ReadonlyArray<DatabaseTable> | null;
  onRun: () => void;
}) {
  const gt = useGT();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [completion, setCompletion] = useState<SqlCompletion | null>(null);
  const [active, setActive] = useState(0);

  const suggest = (sql: string, caret: number) => {
    setCompletion(props.tables === null ? null : sqlCompletions(sql, caret, props.tables));
    setActive(0);
  };

  const accept = (item: SqlCompletionItem) => {
    if (completion === null) return;
    const next = applySqlCompletion(props.value, completion, item.label);
    props.onChange(next.sql);
    setCompletion(null);
    requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      textarea?.focus();
      textarea?.setSelectionRange(next.caret, next.caret);
    });
  };

  return (
    <div className="relative">
      <Textarea
        ref={textareaRef}
        size="sm"
        rows={5}
        value={props.value}
        spellCheck={false}
        aria-label={gt`SQL query`}
        aria-autocomplete="list"
        onChange={(event) => {
          props.onChange(event.target.value);
          suggest(event.target.value, event.target.selectionStart);
        }}
        onBlur={() => setCompletion(null)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            setCompletion(null);
            props.onRun();
            return;
          }
          if (event.key === " " && event.ctrlKey) {
            event.preventDefault();
            suggest(props.value, event.currentTarget.selectionStart);
            return;
          }
          if (completion === null) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const step = event.key === "ArrowDown" ? 1 : -1;
            setActive(
              (current) => (current + step + completion.items.length) % completion.items.length,
            );
          } else if (event.key === "Tab" || event.key === "Enter") {
            const item = completion.items[active];
            if (item === undefined) return;
            event.preventDefault();
            accept(item);
          } else if (event.key === "Escape") {
            event.preventDefault();
            setCompletion(null);
          } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            setCompletion(null);
          }
        }}
      />
      {completion !== null ? (
        <ul
          role="listbox"
          aria-label={gt`Suggestions`}
          className="absolute top-full left-2 z-20 mt-1 max-h-60 w-max min-w-48 max-w-[calc(100%-1rem)] overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground text-xs shadow-md"
        >
          {completion.items.map((item, index) => {
            const Icon = KIND_ICON[item.kind];
            return (
              <li key={`${item.kind}:${item.label}`} role="option" aria-selected={index === active}>
                <button
                  type="button"
                  tabIndex={-1}
                  className={cn(
                    "flex w-full items-center gap-2 rounded px-2 py-1 text-left",
                    index === active ? "bg-accent text-accent-foreground" : "hover:bg-accent/50",
                  )}
                  // Keep focus in the editor so the click lands before blur closes the list.
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => accept(item)}
                >
                  <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate font-mono">{item.label}</span>
                  {item.detail === "" ? null : (
                    <span className="ml-auto truncate pl-3 text-muted-foreground">
                      {item.detail}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
