import type { AccountsOverview } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { accountLinkItems, accountStatusVariant } from "./accounts.logic";

const OVERVIEW: AccountsOverview = {
  project: {
    name: "Acme",
    chromeProfile: "acme.example",
    cli: [
      { kind: "github", label: "acme-dev", detail: null, status: "ok" },
      { kind: "aws", label: "acme", detail: "us-east-1", status: "not-found" },
    ],
    web: [{ label: "Mail", url: "https://mail.example.com/", chromeProfile: "acme.example" }],
    warnings: [],
  },
  personal: {
    name: null,
    chromeProfile: "Default",
    cli: [{ kind: "github", label: "me", detail: null, status: "missing" }],
    web: [{ label: "Mail", url: "https://mail.example.com/", chromeProfile: "Default" }],
    warnings: [],
  },
  personalEnvApplies: false,
};

describe("accountLinkItems", () => {
  it("lists the project's links first, then the personal ones, with distinct keys", () => {
    const items = accountLinkItems(OVERVIEW);
    expect(items.map((item) => [item.group, item.presetName, item.chromeProfile])).toEqual([
      ["project", "Acme", "acme.example"],
      ["personal", null, "Default"],
    ]);
    expect(new Set(items.map((item) => item.key)).size).toBe(2);
    expect(accountLinkItems(null)).toEqual([]);
  });
});

describe("accountStatusVariant", () => {
  it("marks missing tokens as warnings and unknown profiles as errors", () => {
    expect(accountStatusVariant("ok")).toBe("success");
    expect(accountStatusVariant("missing")).toBe("warning");
    expect(accountStatusVariant("not-found")).toBe("error");
  });
});
