import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { T, useGT, Var } from "gt-react";
import { CopyIcon, DownloadIcon, LockIcon } from "lucide-react";
import { useState } from "react";

import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";

import { downloadText } from "../database/databaseExport.logic";
import { Button } from "../ui/button";
import { ScrollArea } from "../ui/scroll-area";
import { toastManager } from "../ui/toast";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import {
  type ApiContract,
  type ContractLabels,
  type ContractOperation,
  contractMarkdown,
  contractOpenApi,
  contractTypeScript,
  operationKey,
} from "./apiContract";
import { apiClientPrompt } from "./askAi.logic";
import { AskAiButton } from "./AskAiButton";

type Scope = "route" | "filtered";

const fileSlug = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "api";

/**
 * The API's contract as a frontend reads it, plus exports to hand it over: Markdown, TypeScript
 * types or a trimmed OpenAPI document, for one route or every route the filter shows.
 */
export function ApiContractView(props: {
  environmentId: EnvironmentId;
  projectId: ProjectId;
  repoName: string;
  baseUrl: string;
  rawSpec: string;
  contract: ApiContract;
  /** The routes the list on the left shows. */
  operations: ReadonlyArray<ContractOperation>;
  selected: ContractOperation | null;
}) {
  const gt = useGT();
  const [scope, setScope] = useState<Scope>("filtered");
  const { copyToClipboard } = useCopyToClipboard<void>({
    onCopy: () => toastManager.add({ type: "success", title: gt`Copied to the clipboard` }),
    onError: () => toastManager.add({ type: "error", title: gt`Could not copy to the clipboard` }),
  });

  const labels: ContractLabels = {
    baseUrl: gt`Base URL`,
    auth: gt`Requires login`,
    authNote: gt`send the token from the login route`,
    deprecated: gt`deprecated`,
    parameters: gt`Parameters`,
    name: gt`Name`,
    location: gt`In`,
    type: gt`Type`,
    required: gt`Required`,
    description: gt`Description`,
    yes: gt`yes`,
    no: gt`no`,
    body: gt`Body`,
    example: gt`Example`,
    responses: gt`Responses`,
    types: gt`Types`,
    untagged: gt`Other routes`,
  };

  const chosen =
    scope === "route" ? (props.selected === null ? [] : [props.selected]) : props.operations;
  const baseName =
    scope === "route" && props.selected !== null
      ? `${fileSlug(props.repoName)}-${fileSlug(operationKey(props.selected))}`
      : fileSlug(props.repoName);
  const markdown = () =>
    contractMarkdown({
      contract: props.contract,
      operations: chosen,
      baseUrl: props.baseUrl,
      labels,
    });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b p-2">
        <ToggleGroup
          aria-label={gt`What to export`}
          value={[scope]}
          onValueChange={(next) => {
            const value = next[0];
            if (value === "route" || value === "filtered") setScope(value);
          }}
        >
          <Toggle value="route" disabled={props.selected === null}>
            <T>This route</T>
          </Toggle>
          <Toggle value="filtered">
            <T>
              Listed routes (<Var>{props.operations.length}</Var>)
            </T>
          </Toggle>
        </ToggleGroup>
        <div className="ml-auto flex flex-wrap items-center gap-0.5">
          <Button
            size="xs"
            variant="ghost-muted"
            disabled={chosen.length === 0}
            onClick={() => copyToClipboard(markdown(), undefined)}
          >
            <CopyIcon />
            <T>Copy Markdown</T>
          </Button>
          <Button
            size="xs"
            variant="ghost-muted"
            disabled={chosen.length === 0}
            onClick={() =>
              downloadText(`${baseName}-contract.md`, markdown(), "text/markdown;charset=utf-8")
            }
          >
            <DownloadIcon />
            <T>Markdown</T>
          </Button>
          <Button
            size="xs"
            variant="ghost-muted"
            disabled={chosen.length === 0}
            onClick={() =>
              downloadText(
                `${baseName}.types.ts`,
                contractTypeScript(props.contract, chosen),
                "text/plain;charset=utf-8",
              )
            }
          >
            <DownloadIcon />
            <T>TypeScript types</T>
          </Button>
          <Button
            size="xs"
            variant="ghost-muted"
            disabled={chosen.length === 0}
            onClick={() =>
              downloadText(
                `${baseName}.openapi.json`,
                contractOpenApi(props.rawSpec, chosen),
                "application/json;charset=utf-8",
              )
            }
          >
            <DownloadIcon />
            <T>OpenAPI</T>
          </Button>
          <AskAiButton
            environmentId={props.environmentId}
            projectId={props.projectId}
            disabled={chosen.length === 0}
            prompt={() =>
              apiClientPrompt({
                repo: props.repoName,
                routes: chosen.map(operationKey),
                typeScript: contractTypeScript(props.contract, chosen),
              })
            }
          >
            <T>Ask AI for a frontend client</T>
          </AskAiButton>
        </div>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        {props.selected === null ? (
          <p className="p-6 text-center text-muted-foreground text-sm">
            <T>
              Pick a route on the left to read its contract, or export every listed route above.
              Filter the list to export one part of the API.
            </T>
          </p>
        ) : (
          <OperationContract operation={props.selected} contract={props.contract} />
        )}
      </ScrollArea>
    </div>
  );
}

function CodeBlock(props: { children: string }) {
  return (
    <pre className="overflow-x-auto rounded-md border bg-muted/40 p-2 font-mono text-xs">
      {props.children}
    </pre>
  );
}

function OperationContract(props: { operation: ContractOperation; contract: ApiContract }) {
  const { operation } = props;
  const types = props.contract.types.filter((type) => operation.typeNames.includes(type.name));
  return (
    <div className="flex flex-col gap-4 p-4 text-sm">
      <div className="flex flex-col gap-1">
        <span className="flex flex-wrap items-center gap-2 font-mono">
          <span className="font-semibold">{operation.method}</span>
          <span>{operation.path}</span>
          {operation.requiresAuth ? (
            <span className="flex items-center gap-1 text-muted-foreground text-xs">
              <LockIcon className="size-3" />
              <T>login</T>
            </span>
          ) : null}
          {operation.deprecated ? (
            <span className="text-muted-foreground text-xs">
              <T>deprecated</T>
            </span>
          ) : null}
        </span>
        {operation.summary ? <span className="font-medium">{operation.summary}</span> : null}
        {operation.description ? (
          <p className="whitespace-pre-wrap text-muted-foreground text-xs">
            {operation.description}
          </p>
        ) : null}
      </div>
      {operation.params.length > 0 ? (
        <section className="flex flex-col gap-1.5">
          <SectionTitle>
            <T>Parameters</T>
          </SectionTitle>
          <table className="w-full text-xs">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="py-1 pr-3 font-medium">
                  <T>Name</T>
                </th>
                <th className="py-1 pr-3 font-medium">
                  <T>In</T>
                </th>
                <th className="py-1 pr-3 font-medium">
                  <T>Type</T>
                </th>
                <th className="py-1 font-medium">
                  <T>Description</T>
                </th>
              </tr>
            </thead>
            <tbody>
              {operation.params.map((param) => (
                <tr key={`${param.in}:${param.name}`} className="border-t align-top">
                  <td className="py-1 pr-3 font-mono">
                    {param.name}
                    {param.required ? <span className="text-destructive-foreground">*</span> : null}
                  </td>
                  <td className="py-1 pr-3 text-muted-foreground">{param.in}</td>
                  <td className="py-1 pr-3 font-mono">{param.type}</td>
                  <td className="py-1 text-muted-foreground">{param.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
      {operation.body !== null ? (
        <section className="flex flex-col gap-1.5">
          <SectionTitle>
            <T>Body</T>
            <span className="font-normal text-muted-foreground"> {operation.body.contentType}</span>
          </SectionTitle>
          <CodeBlock>{operation.body.type}</CodeBlock>
          {operation.body.example !== "" && operation.body.example !== "null" ? (
            <CodeBlock>{operation.body.example}</CodeBlock>
          ) : null}
        </section>
      ) : null}
      {operation.responses.length > 0 ? (
        <section className="flex flex-col gap-1.5">
          <SectionTitle>
            <T>Responses</T>
          </SectionTitle>
          {operation.responses.map((response) => (
            <div key={response.status} className="flex flex-col gap-1">
              <span className="text-xs">
                <span className="font-mono font-semibold">{response.status}</span>{" "}
                <span className="text-muted-foreground">{response.description}</span>
              </span>
              {response.type !== null ? <CodeBlock>{response.type}</CodeBlock> : null}
              {response.example !== "" && response.example !== "null" ? (
                <CodeBlock>{response.example}</CodeBlock>
              ) : null}
            </div>
          ))}
        </section>
      ) : null}
      {types.length > 0 ? (
        <section className="flex flex-col gap-1.5">
          <SectionTitle>
            <T>Types</T>
          </SectionTitle>
          <CodeBlock>{types.map((type) => type.definition).join("\n\n")}</CodeBlock>
        </section>
      ) : null}
    </div>
  );
}

function SectionTitle(props: { children: React.ReactNode }) {
  return (
    <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
      {props.children}
    </span>
  );
}
