import { describe, expect, it } from "vite-plus/test";

import { claudeAccountConfig, resolveWizardNavigation } from "./AddProviderInstanceDialog.logic";

describe("resolveWizardNavigation", () => {
  const invalidId = { instanceIdError: "Instance ID is required." };

  // regression: #2813 the wizard advanced past an invalid instance id
  it("blocks Next from Identity to Config while the instance id is invalid", () => {
    expect(resolveWizardNavigation(1, 2, 3, invalidId)).toEqual({
      kind: "blocked",
      step: 1,
      error: "Instance ID is required.",
    });
  });
});

describe("claudeAccountConfig", () => {
  it("gives a new Claude account its own folder that shares the default conversations", () => {
    expect(claudeAccountConfig({}, "claudeAgent_work")).toEqual({
      homePath: "~/.claude-accounts/claudeAgent_work",
      sharedHomePath: "~/.claude",
    });
  });

  it("keeps a folder the user chose", () => {
    expect(claudeAccountConfig({ homePath: "~/.claude-b", launchArgs: "" }, "x")).toEqual({
      homePath: "~/.claude-b",
      launchArgs: "",
    });
    expect(claudeAccountConfig({ sharedHomePath: "~/main" }, "x")).toEqual({
      homePath: "~/.claude-accounts/x",
      sharedHomePath: "~/main",
    });
  });
});
