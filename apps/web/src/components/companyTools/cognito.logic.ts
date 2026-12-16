/** Wraps a value in single quotes for a POSIX shell. */
export const shellQuote = (value: string) =>
  /^[\w@.+:/=-]+$/.test(value) ? value : `'${value.replaceAll("'", `'"'"'`)}'`;

export type CognitoCommandKind = "inspect" | "resend-invite" | "reset-password" | "enable";

export interface CognitoCommand {
  readonly kind: CognitoCommandKind;
  /** Changes the user in AWS when run. */
  readonly writes: boolean;
  readonly command: string;
}

/**
 * The `aws cognito-idp` commands that fit a user's state, to copy and run by hand. Kov itself only
 * reads: anything that changes AWS stays a command the user decides to run.
 */
export const cognitoCommands = (input: {
  readonly poolId: string;
  readonly username: string;
  readonly status: string;
  readonly enabled: boolean;
  readonly profile: string;
  readonly region: string | null;
}): ReadonlyArray<CognitoCommand> => {
  const tail = [
    `--user-pool-id ${shellQuote(input.poolId)}`,
    `--username ${shellQuote(input.username)}`,
    `--profile ${shellQuote(input.profile)}`,
    ...(input.region === null ? [] : [`--region ${shellQuote(input.region)}`]),
  ].join(" ");
  const commands: Array<CognitoCommand> = [
    { kind: "inspect", writes: false, command: `aws cognito-idp admin-get-user ${tail}` },
  ];
  if (!input.enabled) {
    commands.push({
      kind: "enable",
      writes: true,
      command: `aws cognito-idp admin-enable-user ${tail}`,
    });
  }
  if (input.status === "FORCE_CHANGE_PASSWORD") {
    commands.push({
      kind: "resend-invite",
      writes: true,
      command: `aws cognito-idp admin-create-user --message-action RESEND ${tail}`,
    });
  } else if (input.status === "CONFIRMED" || input.status === "RESET_REQUIRED") {
    commands.push({
      kind: "reset-password",
      writes: true,
      command: `aws cognito-idp admin-reset-user-password ${tail}`,
    });
  }
  return commands;
};

/** Whether a status usually explains "I can't sign in". */
export const isTroubleStatus = (status: string, enabled: boolean) =>
  !enabled || status !== "CONFIRMED";
