import { describe, expect, it } from "vite-plus/test";

import { agentThreadKey, planAgentThread } from "./agentThreads.logic";

describe("agentThreadKey", () => {
  it("keeps one chat per environment, project and agent", () => {
    expect(agentThreadKey("env", "proj", "support")).toBe("kov:agent-thread:env:proj:support");
  });
});

describe("planAgentThread", () => {
  const shell = { title: "Support", archivedAt: null, titleRegeneration: null };

  it("creates a chat when none was saved", () => {
    expect(planAgentThread("Support", null, null)).toEqual({ kind: "create" });
  });

  it("creates a chat when the saved one is gone or archived", () => {
    expect(planAgentThread("Support", "t1", null)).toEqual({ kind: "create" });
    expect(planAgentThread("Support", "t1", { ...shell, archivedAt: "2026-12-16" })).toEqual({
      kind: "create",
    });
  });

  it("reopens the saved chat", () => {
    expect(planAgentThread("Support", "t1", shell)).toEqual({
      kind: "open",
      threadId: "t1",
      rename: false,
    });
  });

  it("names the chat after the agent once the automatic title is done", () => {
    expect(planAgentThread("Support", "t1", { ...shell, title: "Fix login" })).toMatchObject({
      rename: true,
    });
    expect(
      planAgentThread("Support", "t1", {
        ...shell,
        title: "New thread",
        titleRegeneration: { requestId: "r", startedAt: "now" },
      }),
    ).toMatchObject({ rename: false });
  });
});
