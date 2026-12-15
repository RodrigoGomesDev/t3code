import type {
  HttpClientCollection,
  HttpClientHeader,
  HttpClientMethod,
  HttpClientRequestSpec,
  HttpClientSavedRequest,
  HttpClientSendResult,
  ScopedThreadRef,
} from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { T, useGT } from "gt-react";
import { PlusIcon, SaveIcon, SendIcon, Trash2Icon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "~/lib/utils";
import { useQuietThreadShell } from "~/state/entities";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { ScrollArea } from "../ui/scroll-area";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import {
  formatBytes,
  newRequestId,
  prettyBody,
  statusTone,
  upsertRequest,
} from "./httpClientPanel.logic";

const METHODS: ReadonlyArray<HttpClientMethod> = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
];

const emptyHeader = (): HttpClientHeader => ({ name: "", value: "", enabled: true });

const blankRequest = (): HttpClientRequestSpec => ({
  method: "GET",
  url: "",
  headers: [{ name: "Content-Type", value: "application/json", enabled: true }, emptyHeader()],
  body: "",
});

type EditorTab = "headers" | "body";
type ResponseTab = "body" | "headers";

export default function HttpClientPanel(props: { threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const { environmentId } = props.threadRef;
  const projectId = useQuietThreadShell(props.threadRef)?.projectId ?? null;
  const canUse = useAtomValue(serverEnvironment.httpClientSend.permissionAtom(environmentId));
  const send = useAtomCommand(serverEnvironment.httpClientSend);
  const getCollection = useAtomCommand(serverEnvironment.httpClientGetCollection);
  const saveCollection = useAtomCommand(serverEnvironment.httpClientSaveCollection, {
    reportFailure: true,
  });

  const [collection, setCollection] = useState<HttpClientCollection>({ requests: [] });
  const [activeId, setActiveId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [draft, setDraft] = useState<HttpClientRequestSpec>(blankRequest);
  const [editorTab, setEditorTab] = useState<EditorTab>("headers");
  const [responseTab, setResponseTab] = useState<ResponseTab>("body");
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<HttpClientSendResult | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads the project's saved requests from the server.
  useEffect(() => {
    if (projectId === null || !canUse) return;
    let cancelled = false;
    void getCollection({ environmentId, input: { projectId } }).then((response) => {
      if (!cancelled && response._tag === "Success") setCollection(response.value);
    });
    return () => {
      cancelled = true;
    };
  }, [environmentId, projectId, canUse, getCollection]);

  if (!canUse) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center text-muted-foreground text-sm">
        <T>You need permission to operate terminals on this environment to send HTTP requests.</T>
      </div>
    );
  }

  const persist = (next: HttpClientCollection) => {
    setCollection(next);
    if (projectId === null) return;
    void saveCollection({ environmentId, input: { projectId, collection: next } });
  };

  const updateDraft = (patch: Partial<HttpClientRequestSpec>) =>
    setDraft((previous) => ({ ...previous, ...patch }));

  const updateHeader = (index: number, patch: Partial<HttpClientHeader>) => {
    const headers = draft.headers.map((header, i) =>
      i === index ? { ...header, ...patch } : header,
    );
    const last = headers.at(-1);
    if (last && (last.name !== "" || last.value !== "")) headers.push(emptyHeader());
    updateDraft({ headers });
  };

  const removeHeader = (index: number) => {
    const headers = draft.headers.filter((_, i) => i !== index);
    updateDraft({ headers: headers.length === 0 ? [emptyHeader()] : headers });
  };

  const sendRequest = async () => {
    if (draft.url.trim() === "" || sending) return;
    setSending(true);
    const response = await send({ environmentId, input: { request: draft } });
    setSending(false);
    setResult(
      response._tag === "Success"
        ? response.value
        : { _tag: "Failed", message: gt`The server could not send this request.`, timedOut: false },
    );
  };

  const saveRequest = () => {
    const id = activeId ?? newRequestId(Date.now());
    const saved: HttpClientSavedRequest = {
      id,
      name: name.trim() === "" ? draft.url.trim() || gt`Untitled request` : name.trim(),
      request: draft,
    };
    setActiveId(id);
    setName(saved.name);
    persist(upsertRequest(collection, saved));
  };

  const openRequest = (saved: HttpClientSavedRequest) => {
    setActiveId(saved.id);
    setName(saved.name);
    setDraft({ ...saved.request, headers: [...saved.request.headers, emptyHeader()] });
    setResult(null);
  };

  const newRequest = () => {
    setActiveId(null);
    setName("");
    setDraft(blankRequest());
    setResult(null);
  };

  const deleteRequest = (id: string) => {
    persist({ requests: collection.requests.filter((request) => request.id !== id) });
    if (id === activeId) newRequest();
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {collection.requests.length > 0 ? (
        <div className="max-h-40 shrink-0 border-b">
          <ScrollArea className="max-h-40">
            <ul className="flex flex-col p-1">
              {collection.requests.map((saved) => (
                <li key={saved.id} className="flex items-center">
                  <button
                    type="button"
                    onClick={() => openRequest(saved)}
                    className={cn(
                      "flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-accent",
                      saved.id === activeId && "bg-accent",
                    )}
                  >
                    <span className="w-14 shrink-0 font-mono text-2xs text-muted-foreground">
                      {saved.request.method}
                    </span>
                    <span className="truncate">{saved.name}</span>
                  </button>
                  <Button
                    size="icon-xs"
                    variant="ghost-destructive"
                    aria-label={gt`Delete saved request`}
                    onClick={() => deleteRequest(saved.id)}
                  >
                    <Trash2Icon />
                  </Button>
                </li>
              ))}
            </ul>
          </ScrollArea>
        </div>
      ) : null}

      <div className="flex shrink-0 flex-col gap-2 border-b p-2">
        <div className="flex items-center gap-1.5">
          <Input
            size="sm"
            value={name}
            placeholder={gt`Request name`}
            aria-label={gt`Request name`}
            onChange={(event) => setName(event.target.value)}
          />
          <Button size="xs" variant="outline" onClick={saveRequest}>
            <SaveIcon />
            <T>Save</T>
          </Button>
          <Button size="icon-xs" variant="ghost" aria-label={gt`New request`} onClick={newRequest}>
            <PlusIcon />
          </Button>
        </div>
        <form
          className="flex items-center gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            void sendRequest();
          }}
        >
          <Select
            value={draft.method}
            onValueChange={(method) => {
              if (method !== null) updateDraft({ method });
            }}
          >
            <SelectTrigger size="sm" className="w-24 shrink-0" aria-label={gt`Method`}>
              <SelectValue />
            </SelectTrigger>
            <SelectPopup>
              {METHODS.map((method) => (
                <SelectItem key={method} value={method}>
                  {method}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
          <Input
            size="sm"
            value={draft.url}
            placeholder="https://api.example.com/v1/items"
            aria-label={gt`URL`}
            onChange={(event) => updateDraft({ url: event.target.value })}
          />
          <Button size="xs" type="submit" disabled={sending || draft.url.trim() === ""}>
            {sending ? <Spinner /> : <SendIcon />}
            <T>Send</T>
          </Button>
        </form>
        <ToggleGroup
          aria-label={gt`Request part`}
          className="w-full *:flex-1"
          value={[editorTab]}
          onValueChange={(next) => {
            const value = next[0];
            if (value === "headers" || value === "body") setEditorTab(value);
          }}
        >
          <Toggle value="headers">
            <T>Headers</T>
          </Toggle>
          <Toggle value="body">
            <T>Body</T>
          </Toggle>
        </ToggleGroup>
        {editorTab === "headers" ? (
          <div className="flex flex-col gap-1">
            {draft.headers.map((header, index) => (
              // oxlint-disable-next-line react/no-array-index-key -- header rows have no identity of their own.
              <div key={index} className="flex items-center gap-1.5">
                <Checkbox
                  checked={header.enabled}
                  aria-label={gt`Send this header`}
                  onCheckedChange={(enabled) => updateHeader(index, { enabled })}
                />
                <Input
                  size="sm"
                  value={header.name}
                  placeholder={gt`Name`}
                  aria-label={gt`Header name`}
                  onChange={(event) => updateHeader(index, { name: event.target.value })}
                />
                <Input
                  size="sm"
                  value={header.value}
                  placeholder={gt`Value`}
                  aria-label={gt`Header value`}
                  onChange={(event) => updateHeader(index, { value: event.target.value })}
                />
                <Button
                  size="icon-xs"
                  variant="ghost-muted"
                  aria-label={gt`Remove header`}
                  onClick={() => removeHeader(index)}
                >
                  <XIcon />
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <Textarea
            size="sm"
            rows={8}
            value={draft.body}
            placeholder={draft.method === "GET" ? gt`GET requests are sent without a body.` : "{}"}
            aria-label={gt`Request body`}
            onChange={(event) => updateDraft({ body: event.target.value })}
          />
        )}
      </div>

      <HttpClientResponse
        result={result}
        tab={responseTab}
        onTabChange={setResponseTab}
        sending={sending}
      />
    </div>
  );
}

export function HttpClientResponse(props: {
  result: HttpClientSendResult | null;
  tab: ResponseTab;
  onTabChange: (tab: ResponseTab) => void;
  sending: boolean;
}) {
  const gt = useGT();
  const { result } = props;
  if (result === null) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-center text-muted-foreground text-sm">
        {props.sending ? <Spinner /> : <T>Send a request to see the response here.</T>}
      </div>
    );
  }
  if (result._tag === "Failed") {
    return (
      <div className="flex flex-1 flex-col gap-1 p-3 text-sm">
        <span className="font-medium text-destructive-foreground">
          {result.timedOut ? <T>Timed out</T> : <T>Request failed</T>}
        </span>
        <span className="break-words font-mono text-muted-foreground text-xs">
          {result.message}
        </span>
      </div>
    );
  }
  const tone = statusTone(result.status);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-3 border-b px-3 py-1.5 text-xs">
        <span
          className={cn(
            "font-mono font-semibold",
            tone === "success" && "text-success-foreground",
            tone === "redirect" && "text-info-foreground",
            tone === "error" && "text-destructive-foreground",
          )}
        >
          {result.status}
        </span>
        <span className="text-muted-foreground">{result.durationMs} ms</span>
        <span className="text-muted-foreground">{formatBytes(result.bodyBytes)}</span>
        <ToggleGroup
          aria-label={gt`Response part`}
          className="ml-auto"
          value={[props.tab]}
          onValueChange={(next) => {
            const value = next[0];
            if (value === "body" || value === "headers") props.onTabChange(value);
          }}
        >
          <Toggle value="body">
            <T>Body</T>
          </Toggle>
          <Toggle value="headers">
            <T>Headers</T>
          </Toggle>
        </ToggleGroup>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        {props.tab === "body" ? (
          <pre className="whitespace-pre-wrap break-words p-3 font-mono text-xs">
            {prettyBody(result.body, result.headers)}
            {result.bodyTruncated ? (
              <span className="block pt-2 text-muted-foreground">
                <T>Response truncated to the first 2 MB.</T>
              </span>
            ) : null}
          </pre>
        ) : (
          <dl className="grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1 p-3 font-mono text-xs">
            {result.headers.map((header) => (
              <div key={header.name} className="contents">
                <dt className="text-muted-foreground">{header.name}</dt>
                <dd className="break-all">{header.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </ScrollArea>
    </div>
  );
}
