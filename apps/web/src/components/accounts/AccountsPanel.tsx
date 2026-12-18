import type {
  AccountCliKind,
  AccountCliSummary,
  AccountStatus,
  AccountsOverview,
  EnvironmentId,
  ProjectId,
} from "@t3tools/contracts";
import { T, useGT, Var } from "gt-react";
import {
  CloudIcon,
  DatabaseZapIcon,
  ExternalLinkIcon,
  GithubIcon,
  GitlabIcon,
  KeyRoundIcon,
  RefreshCwIcon,
  TriangleAlertIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";
import { type AccountLinkItem, accountLinkItems, accountStatusVariant } from "./accounts.logic";

const KIND_ICONS: Record<AccountCliKind, ReactNode> = {
  github: <GithubIcon className="size-4 shrink-0 text-muted-foreground" />,
  gitlab: <GitlabIcon className="size-4 shrink-0 text-muted-foreground" />,
  aws: <CloudIcon className="size-4 shrink-0 text-muted-foreground" />,
  supabase: <DatabaseZapIcon className="size-4 shrink-0 text-muted-foreground" />,
  env: <KeyRoundIcon className="size-4 shrink-0 text-muted-foreground" />,
};

/** A project's accounts query, shared by the Tools page, the thread header and the palette. */
export function useAccountsOverview(environmentId: EnvironmentId, projectId: ProjectId) {
  return useEnvironmentQuery(
    serverEnvironment.accountsOverview({ environmentId, input: { projectId } }),
  );
}

/** Opens an account link in its Chrome profile on the server's machine, with a toast on fallback. */
export function useOpenAccountLink() {
  const gt = useGT();
  const openWeb = useAtomCommand(serverEnvironment.accountsOpenWeb, {
    label: "accounts.open-web",
    reportFailure: false,
  });
  return async (
    environmentId: EnvironmentId,
    link: Pick<AccountLinkItem, "url" | "chromeProfile" | "label">,
  ) => {
    const response = await openWeb({
      environmentId,
      input: { url: link.url, chromeProfile: link.chromeProfile },
    });
    if (response._tag !== "Success") {
      toastManager.add({ type: "error", title: gt`Could not open ${link.label}` });
      return;
    }
    const warning = response.value.warning;
    if (warning === "chrome-not-found") {
      toastManager.add({
        type: "warning",
        title: gt`Opened ${link.label} in the default browser`,
        description: gt`Google Chrome was not found on this computer.`,
      });
    } else if (warning === "profile-not-found") {
      toastManager.add({
        type: "warning",
        title: gt`Opened ${link.label} in the default browser`,
        description: gt`Chrome has no profile named ${link.chromeProfile ?? ""}.`,
      });
    }
  };
}

function useStatusLabel() {
  const gt = useGT();
  return (status: AccountStatus) => {
    switch (status) {
      case "ok":
        return gt({ context: "account status" })`ok`;
      case "missing":
        return gt`missing token`;
      case "not-found":
        return gt`profile not found`;
    }
  };
}

function CliAccountRow(props: { account: AccountCliSummary }) {
  const statusLabel = useStatusLabel();
  const { account } = props;
  return (
    <div className="flex items-center gap-2 px-3 py-2 text-sm">
      {KIND_ICONS[account.kind]}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">{account.label}</span>
        <span className="truncate text-muted-foreground text-xs">
          {account.kind}
          {account.detail === null ? null : ` · ${account.detail}`}
        </span>
      </span>
      <Badge size="sm" variant={accountStatusVariant(account.status)}>
        {statusLabel(account.status)}
      </Badge>
    </div>
  );
}

function WebLinks(props: {
  links: ReadonlyArray<AccountLinkItem>;
  onOpen: (link: AccountLinkItem) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {props.links.map((link) => (
        <Button key={link.key} size="sm" variant="outline" onClick={() => props.onOpen(link)}>
          <ExternalLinkIcon />
          {link.label}
        </Button>
      ))}
    </div>
  );
}

function GroupTitle(props: { children: ReactNode }) {
  return (
    <h3 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
      {props.children}
    </h3>
  );
}

function Warnings(props: { warnings: ReadonlyArray<string> }) {
  if (props.warnings.length === 0) return null;
  return (
    <ul className="flex flex-col gap-0.5 text-warning-foreground text-xs">
      {props.warnings.map((warning) => (
        <li key={warning} className="flex items-start gap-1">
          <TriangleAlertIcon className="mt-0.5 size-3 shrink-0" />
          <span>{warning}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The project's accounts: CLI accounts its terminals and agents get, with their status, and web
 * links that open in the company's Chrome profile, then the personal links.
 */
export function AccountsContent(props: {
  environmentId: EnvironmentId;
  overview: AccountsOverview | null;
  isPending: boolean;
  error: string | null;
  onRefresh: () => void;
  projectName: string | null;
}) {
  const gt = useGT();
  const openLink = useOpenAccountLink();
  const { overview } = props;
  if (overview === null) {
    if (props.error !== null) {
      return <p className="text-destructive-foreground text-xs">{props.error}</p>;
    }
    return (
      <div className="flex justify-center py-2">
        <Spinner />
      </div>
    );
  }
  const links = accountLinkItems(overview);
  const projectLinks = links.filter((link) => link.group === "project");
  const personalLinks = links.filter((link) => link.group === "personal");
  const project = overview.project;
  const projectTitle = project?.name ?? props.projectName ?? gt`This project`;
  const open = (link: AccountLinkItem) => void openLink(props.environmentId, link);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <GroupTitle>{projectTitle}</GroupTitle>
          {project?.chromeProfile ? (
            <span className="truncate text-muted-foreground text-xs">
              <T>
                Chrome: <Var>{project.chromeProfile}</Var>
              </T>
            </span>
          ) : null}
          <Button
            className="ms-auto"
            size="icon-xs"
            variant="ghost"
            aria-label={gt`Check the accounts again`}
            disabled={props.isPending}
            onClick={props.onRefresh}
          >
            <RefreshCwIcon />
          </Button>
        </div>
        {project === null ? (
          <p className="text-muted-foreground text-xs">
            {overview.personalEnvApplies ? (
              <T>
                No accounts for this project yet, so its terminals and agents get the personal ones.
                Add <code>.kov/accounts.json</code> to give it its own.
              </T>
            ) : (
              <T>
                No accounts for this project yet. Add <code>.kov/accounts.json</code> and its
                terminals and agents get them automatically.
              </T>
            )}
          </p>
        ) : (
          <>
            {project.cli.length > 0 ? (
              <div className="flex flex-col divide-y rounded-lg border">
                {project.cli.map((account) => (
                  <CliAccountRow key={`${account.kind}:${account.label}`} account={account} />
                ))}
              </div>
            ) : null}
            {projectLinks.length > 0 ? <WebLinks links={projectLinks} onOpen={open} /> : null}
            <Warnings warnings={project.warnings} />
          </>
        )}
      </div>
      {overview.personal !== null ? (
        <div className="flex flex-col gap-2">
          <GroupTitle>{overview.personal.name ?? gt`Personal`}</GroupTitle>
          {overview.personalEnvApplies && overview.personal.cli.length > 0 ? (
            <div className="flex flex-col divide-y rounded-lg border">
              {overview.personal.cli.map((account) => (
                <CliAccountRow key={`${account.kind}:${account.label}`} account={account} />
              ))}
            </div>
          ) : null}
          {personalLinks.length > 0 ? (
            <WebLinks links={personalLinks} onOpen={open} />
          ) : (
            <p className="text-muted-foreground text-xs">
              <T>No personal links yet.</T>
            </p>
          )}
          <Warnings warnings={overview.personal.warnings} />
        </div>
      ) : null}
    </div>
  );
}

/** The accounts section with its own query, for the Tools page. */
export function AccountsPanel(props: {
  environmentId: EnvironmentId;
  projectId: ProjectId;
  projectName: string | null;
}) {
  const query = useAccountsOverview(props.environmentId, props.projectId);
  return (
    <AccountsContent
      environmentId={props.environmentId}
      overview={query.data}
      isPending={query.isPending}
      error={query.error}
      onRefresh={query.refresh}
      projectName={props.projectName}
    />
  );
}
