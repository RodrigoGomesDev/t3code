import { describe, expect, it } from "vite-plus/test";

import { cognitoCommands, isTroubleStatus, shellQuote } from "./cognito.logic";

describe("cognitoCommands", () => {
  const base = { poolId: "us-east-1_A", username: "abc-1", profile: "acme", region: "us-east-1" };

  it("offers a read for everyone and a reset for a confirmed user", () => {
    expect(cognitoCommands({ ...base, status: "CONFIRMED", enabled: true })).toEqual([
      {
        kind: "inspect",
        writes: false,
        command:
          "aws cognito-idp admin-get-user --user-pool-id us-east-1_A --username abc-1 --profile acme --region us-east-1",
      },
      {
        kind: "reset-password",
        writes: true,
        command:
          "aws cognito-idp admin-reset-user-password --user-pool-id us-east-1_A --username abc-1 --profile acme --region us-east-1",
      },
    ]);
  });

  it("resends the invite to a user who never set a password, and enables a disabled one", () => {
    const kinds = cognitoCommands({
      ...base,
      region: null,
      status: "FORCE_CHANGE_PASSWORD",
      enabled: false,
    }).map((item) => item.kind);
    expect(kinds).toEqual(["inspect", "enable", "resend-invite"]);
  });

  it("quotes odd usernames for the shell", () => {
    expect(shellQuote("ana@b.co")).toBe("ana@b.co");
    expect(shellQuote("a b'c")).toBe(`'a b'"'"'c'`);
  });

  it("flags statuses that block sign-in", () => {
    expect(isTroubleStatus("CONFIRMED", true)).toBe(false);
    expect(isTroubleStatus("CONFIRMED", false)).toBe(true);
    expect(isTroubleStatus("FORCE_CHANGE_PASSWORD", true)).toBe(true);
  });
});
