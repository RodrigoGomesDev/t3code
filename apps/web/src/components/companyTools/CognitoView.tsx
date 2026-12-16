import type {
  EnvironmentId,
  ProjectId,
  WorkspaceCognitoUser,
  WorkspaceCognitoUsersResult,
} from "@t3tools/contracts";
import { part, plural, T, useGT, Var } from "gt-react";
import { CopyIcon, SearchIcon, TriangleAlertIcon } from "lucide-react";
import { useRef, useState } from "react";

import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { ScrollArea } from "../ui/scroll-area";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";
import { AskAiButton } from "./AskAiButton";
import { type CognitoCommandKind, cognitoCommands, isTroubleStatus } from "./cognito.logic";

const formatDate = (iso: string | null) => {
  if (iso === null) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
};

const cognitoPrompt = (input: {
  readonly envName: string;
  readonly query: string;
  readonly result: Extract<WorkspaceCognitoUsersResult, { _tag: "Users" }>;
}) => {
  const lines = input.result.matches.flatMap((match) =>
    match.users.map(
      (user) =>
        `- ${match.poolName} (${match.poolId}): username ${user.username}, email ${user.email ?? "none"}, status ${user.status}${user.enabled ? "" : ", DISABLED"}, email verified ${user.emailVerified ? "yes" : "no"}, groups ${user.groups.join(", ") || "none"}`,
    ),
  );
  return [
    `I looked up \`${input.query}\` in the Cognito user pools of the \`${input.envName}\` environment, from Kov's Tools page (${input.result.searchedPools} pools searched).`,
    "",
    lines.length === 0 ? "Nobody matched." : lines.join("\n"),
    "",
    "Help me sort out this person's access. Read before changing anything, and propose the exact `aws cognito-idp` command or SQL for me to approve.",
    "",
    "",
  ].join("\n");
};

/** Finds a person in every Cognito user pool of an environment's AWS account. Read-only. */
export function CognitoView(props: {
  environmentId: EnvironmentId;
  projectId: ProjectId;
  envName: string;
  awsProfile: string;
}) {
  const gt = useGT();
  const { environmentId, projectId, envName } = props;
  const lookUp = useAtomCommand(serverEnvironment.workspaceToolsCognitoUsers);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<WorkspaceCognitoUsersResult | null>(null);
  const [shownQuery, setShownQuery] = useState("");
  // Only the latest search may write its results.
  const searchToken = useRef(0);
  const unreachableMessage = gt`Could not reach the server.`;
  const { copyToClipboard } = useCopyToClipboard<void>({
    onCopy: () => toastManager.add({ type: "success", title: gt`Copied to the clipboard` }),
    onError: () => toastManager.add({ type: "error", title: gt`Could not copy to the clipboard` }),
  });

  const commandLabels: Record<CognitoCommandKind, string> = {
    inspect: gt`See everything about the user`,
    "resend-invite": gt`Resend the invite email`,
    "reset-password": gt`Send a password reset`,
    enable: gt`Enable the user`,
  };

  const statusHint = (user: WorkspaceCognitoUser) => {
    if (!user.enabled) return gt`Disabled: they cannot sign in until enabled.`;
    switch (user.status) {
      case "CONFIRMED":
        return null;
      case "FORCE_CHANGE_PASSWORD":
        return gt`Never set their own password: they must sign in with the temporary one, or get a new invite.`;
      case "RESET_REQUIRED":
        return gt`Must reset their password before signing in.`;
      case "UNCONFIRMED":
        return gt`Signed up but never confirmed the code sent by email.`;
      default:
        return gt`Status ${user.status} may block sign-in.`;
    }
  };

  const search = async () => {
    const text = query.trim();
    if (text === "") return;
    const token = ++searchToken.current;
    setLoading(true);
    const response = await lookUp({
      environmentId,
      input: { projectId, environment: envName, query: text },
    });
    if (token !== searchToken.current) return;
    setLoading(false);
    setShownQuery(text);
    setResult(
      response._tag === "Success"
        ? response.value
        : { _tag: "Failed", message: unreachableMessage },
    );
  };

  const users = result?._tag === "Users" ? result : null;
  const total = users?.matches.reduce((sum, match) => sum + match.users.length, 0) ?? 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col gap-2 border-b p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-sm">
            <T>Cognito users</T>
          </span>
          <span className="text-muted-foreground text-xs">
            <T>
              AWS profile{" "}
              <code>
                <Var>{props.awsProfile}</Var>
              </code>
              , read-only
            </T>
          </span>
        </div>
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void search();
          }}
        >
          <Input
            size="sm"
            className="min-w-56 flex-1"
            placeholder={gt`Email, the start of one, or the user's sub`}
            aria-label={gt`Who to look up`}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <Button size="sm" type="submit" disabled={query.trim() === "" || loading}>
            {loading ? <Spinner /> : <SearchIcon />}
            <T>Search every pool</T>
          </Button>
        </form>
      </div>
      {result === null ? (
        <p className="p-4 text-muted-foreground text-xs">
          <T>
            Finds the person in every user pool of this AWS account at once: which pools have them,
            their status and groups. Signing in on the wrong pool is the usual cause of &quot;I
            can&apos;t sign in&quot;. Kov only reads; commands that change a user are for you to
            copy and run.
          </T>
        </p>
      ) : result._tag === "Failed" ? (
        <p className="whitespace-pre-wrap p-4 text-destructive-foreground text-xs">
          {result.message}
        </p>
      ) : (
        <>
          <div className="flex shrink-0 items-center gap-2 border-b px-3 py-1.5 text-muted-foreground text-xs">
            <span>
              {gt`${plural(
                { count: result.searchedPools },
                {
                  one: part`${{ total }} found in ${{ count: result.searchedPools }} pool searched`,
                  other: part`${{ total }} found in ${{ count: result.searchedPools }} pools searched`,
                },
              )}`}
            </span>
            {users !== null ? (
              <span className="ml-auto">
                <AskAiButton
                  environmentId={environmentId}
                  projectId={projectId}
                  prompt={() => cognitoPrompt({ envName, query: shownQuery, result: users })}
                />
              </span>
            ) : null}
          </div>
          <ScrollArea className="min-h-0 flex-1">
            <div className="flex flex-col gap-3 p-3">
              {result.matches.length === 0 ? (
                <p className="text-muted-foreground text-xs">
                  <T>
                    Nobody matched. Cognito compares emails exactly as stored: try the start of the
                    email.
                  </T>
                </p>
              ) : null}
              {result.matches.map((match) => (
                <section key={match.poolId} className="flex flex-col gap-2 rounded-md border p-3">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="font-medium text-sm">{match.poolName}</span>
                    <code className="text-muted-foreground text-xs">{match.poolId}</code>
                  </div>
                  {match.users.map((user) => {
                    const hint = statusHint(user);
                    return (
                      <div
                        key={user.username}
                        className="flex flex-col gap-1.5 border-t pt-2 first-of-type:border-t-0 first-of-type:pt-0"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm">{user.email ?? user.username}</span>
                          {user.name !== null ? (
                            <span className="text-muted-foreground text-xs">{user.name}</span>
                          ) : null}
                          <Badge
                            variant={
                              isTroubleStatus(user.status, user.enabled) ? "warning" : "success"
                            }
                          >
                            {user.enabled ? user.status : gt`DISABLED`}
                          </Badge>
                          {user.emailVerified ? null : (
                            <Badge variant="outline">
                              <T>email not verified</T>
                            </Badge>
                          )}
                          {user.groups.map((group) => (
                            <Badge key={group} variant="secondary">
                              {group}
                            </Badge>
                          ))}
                        </div>
                        {hint !== null ? (
                          <p className="flex items-center gap-1.5 text-warning-foreground text-xs">
                            <TriangleAlertIcon className="size-3.5 shrink-0" />
                            {hint}
                          </p>
                        ) : null}
                        <p className="text-muted-foreground text-xs">
                          <T>
                            username{" "}
                            <code>
                              <Var>{user.username}</Var>
                            </code>{" "}
                            · created <Var>{formatDate(user.created) ?? "?"}</Var> · changed{" "}
                            <Var>{formatDate(user.modified) ?? "?"}</Var>
                          </T>
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {cognitoCommands({
                            poolId: match.poolId,
                            username: user.username,
                            status: user.status,
                            enabled: user.enabled,
                            profile: result.profile,
                            region: result.region,
                          }).map((command) => (
                            <Button
                              key={command.kind}
                              size="xs"
                              variant={command.writes ? "outline" : "ghost-muted"}
                              title={
                                command.writes
                                  ? gt`Copies the command. It changes the user in AWS when you run it.`
                                  : gt`Copies the command. It only reads.`
                              }
                              onClick={() => copyToClipboard(command.command)}
                            >
                              <CopyIcon />
                              {commandLabels[command.kind]}
                            </Button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </section>
              ))}
              {result.failures.length > 0 ? (
                <details className="text-muted-foreground text-xs">
                  <summary>
                    {gt`${plural(
                      { count: result.failures.length },
                      {
                        one: part`AWS refused to search ${{ count: result.failures.length }} pool`,
                        other: part`AWS refused to search ${{ count: result.failures.length }} pools`,
                      },
                    )}`}
                  </summary>
                  <ul className="mt-1 flex flex-col gap-0.5">
                    {result.failures.map((failure) => (
                      <li key={failure.poolName}>
                        {failure.poolName}: {failure.message}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </div>
          </ScrollArea>
        </>
      )}
    </div>
  );
}
