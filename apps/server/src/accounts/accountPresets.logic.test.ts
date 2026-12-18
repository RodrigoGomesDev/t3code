import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import {
  openUrlArgs,
  parseAccountPreset,
  parseAwsProfiles,
  parseChromeProfiles,
  resolveAccountEnv,
  resolveChromeProfileDir,
  type SecretCommand,
  summarizePreset,
} from "./accountPresets.logic.ts";

const PRESET = JSON.stringify({
  name: "Acme",
  chromeProfile: "acme.example",
  extra: { ignored: true },
  accounts: [
    { kind: "github", user: "acme-dev" },
    { kind: "gitlab", host: "git.acme.example", user: "dev.acme" },
    { kind: "aws", profile: "acme", region: "us-east-1" },
    { kind: "supabase", keychain: "kov-supabase-acme" },
    { kind: "env", name: "ACME_API_KEY", keychain: "acme-api" },
    { kind: "web", label: "Mail", url: "https://mail.example.com/" },
    { kind: "web", label: "Board", url: "https://board.example.com/", chromeProfile: "Other" },
  ],
});

describe("parseAccountPreset", () => {
  it("reads every kind and ignores unknown fields", () => {
    const preset = parseAccountPreset(PRESET);
    expect(preset.name).toBe("Acme");
    expect(preset.chromeProfile).toBe("acme.example");
    expect(preset.warnings).toEqual([]);
    expect(preset.cli).toEqual([
      { kind: "github", user: "acme-dev" },
      { kind: "gitlab", host: "git.acme.example", user: "dev.acme" },
      { kind: "aws", profile: "acme", region: "us-east-1" },
      { kind: "supabase", keychain: "kov-supabase-acme" },
      { kind: "env", name: "ACME_API_KEY", keychain: "acme-api" },
    ]);
    expect(preset.web).toEqual([
      { label: "Mail", url: "https://mail.example.com/", chromeProfile: null },
      { label: "Board", url: "https://board.example.com/", chromeProfile: "Other" },
    ]);
  });

  it("skips invalid entries with a warning and keeps the rest", () => {
    const preset = parseAccountPreset(
      JSON.stringify({
        accounts: [
          { kind: "github" },
          { kind: "env", name: "PATH", keychain: "x" },
          { kind: "env", name: "not valid", keychain: "x" },
          { kind: "web", label: "Files", url: "file:///etc/passwd" },
          { kind: "slack", user: "a" },
          "nope",
          { kind: "aws", profile: "ok" },
        ],
      }),
    );
    expect(preset.cli).toEqual([{ kind: "aws", profile: "ok", region: null }]);
    expect(preset.warnings).toHaveLength(6);
  });

  it("turns broken JSON into an empty preset that still counts as the project's", () => {
    const preset = parseAccountPreset("{ nope");
    expect(preset.cli).toEqual([]);
    expect(preset.warnings).toEqual(["Not valid JSON."]);
  });
});

describe("resolveAccountEnv", () => {
  const FAKE_SECRET = "fake-value";
  const calls: string[] = [];
  const run: SecretCommand = (command, args) => {
    calls.push(`${command} ${args.join(" ")}`);
    if (command === "glab") return Effect.succeed(null);
    return Effect.succeed(`${FAKE_SECRET}-${command}`);
  };

  it.effect("maps each account to its variables and reports what is missing", () =>
    Effect.gen(function* () {
      calls.length = 0;
      const preset = parseAccountPreset(PRESET);
      const result = yield* resolveAccountEnv(preset.cli, run, new Set(["other"]));
      expect(result.env).toEqual({
        GH_TOKEN: `${FAKE_SECRET}-gh`,
        GITHUB_TOKEN: `${FAKE_SECRET}-gh`,
        AWS_PROFILE: "acme",
        AWS_REGION: "us-east-1",
        AWS_DEFAULT_REGION: "us-east-1",
        SUPABASE_ACCESS_TOKEN: `${FAKE_SECRET}-security`,
        ACME_API_KEY: `${FAKE_SECRET}-security`,
      });
      expect(result.statuses).toEqual(["ok", "missing", "not-found", "ok", "ok"]);
      expect(calls).toEqual([
        "gh auth token --user acme-dev",
        "glab config get token --host git.acme.example",
        "security find-generic-password -s kov-supabase-acme -w",
        "security find-generic-password -s acme-api -w",
      ]);
    }),
  );

  it.effect("sets GITLAB_HOST only for a self-hosted GitLab", () =>
    Effect.gen(function* () {
      const result = yield* resolveAccountEnv(
        [{ kind: "gitlab", host: "gitlab.com", user: null }],
        () => Effect.succeed(FAKE_SECRET),
        new Set(),
      );
      expect(result.env).toEqual({ GITLAB_TOKEN: FAKE_SECRET });
    }),
  );

  it.effect(
    "summarizes without values, with the preset's Chrome profile as the links' default",
    () =>
      Effect.gen(function* () {
        const preset = parseAccountPreset(PRESET);
        const { statuses } = yield* resolveAccountEnv(preset.cli, run, new Set(["acme"]));
        const summary = summarizePreset(preset, statuses);
        expect(JSON.stringify(summary)).not.toContain(FAKE_SECRET);
        expect(summary.cli[2]).toEqual({
          kind: "aws",
          label: "acme",
          detail: "us-east-1",
          status: "ok",
        });
        expect(summary.web.map((link) => link.chromeProfile)).toEqual(["acme.example", "Other"]);
      }),
  );
});

describe("parseAwsProfiles", () => {
  it("reads profiles from both AWS files", () => {
    const profiles = parseAwsProfiles(
      "[default]\nregion=us-east-1\n[profile acme]\nregion=sa-east-1\n",
      "[personal]\naws_access_key_id=x\n",
    );
    expect([...profiles].toSorted()).toEqual(["acme", "default", "personal"]);
  });
});

describe("Chrome profiles", () => {
  const LOCAL_STATE = JSON.stringify({
    profile: {
      info_cache: {
        Default: { name: "Personal" },
        "Profile 3": { name: "acme.example" },
        "Profile 4": { name: "Other Co" },
      },
    },
  });

  it("finds a profile by folder or by display name", () => {
    const profiles = parseChromeProfiles(LOCAL_STATE);
    expect(resolveChromeProfileDir(profiles, "Profile 4")).toBe("Profile 4");
    expect(resolveChromeProfileDir(profiles, "acme.example")).toBe("Profile 3");
    expect(resolveChromeProfileDir(profiles, "other co")).toBe("Profile 4");
    expect(resolveChromeProfileDir(profiles, "missing")).toBeNull();
    expect(parseChromeProfiles("not json")).toEqual([]);
  });

  it("opens a profile through Chrome, or the default browser without one", () => {
    expect(openUrlArgs("https://a.example/", "Profile 3")).toEqual([
      "-na",
      "Google Chrome",
      "--args",
      "--profile-directory=Profile 3",
      "https://a.example/",
    ]);
    expect(openUrlArgs("https://a.example/", null)).toEqual(["https://a.example/"]);
  });
});
