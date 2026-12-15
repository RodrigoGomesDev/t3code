import { describe, expect, it } from "vite-plus/test";

import { summarizeT3ToolCalls, type T3ToolSummaryCall } from "./t3ToolSummary.ts";

function completed(input: unknown, output?: unknown): T3ToolSummaryCall {
  return { input, output, outcome: "completed" };
}

describe("summarizeT3ToolCalls", () => {
  it("excludes failed and unfinished sends even if the provider reports completed", () => {
    const calls: T3ToolSummaryCall[] = [
      completed({ threadId: "success" }, { messageId: "ok", threadId: "success" }),
      completed(
        { threadId: "failed" },
        { isError: true, structuredContent: { threadId: "failed" } },
      ),
      completed({ threadId: "failed" }, [
        { type: "text", text: JSON.stringify({ _tag: "OrchestratorMcpFailure" }) },
      ]),
      { input: { threadId: "cancelled" }, output: undefined, outcome: "unfinished" },
    ];
    expect(summarizeT3ToolCalls("thread-send", calls)).toEqual({
      label: "Sent 1 message to 1 thread",
      failedCount: 2,
    });
    expect(summarizeT3ToolCalls("thread-send", [calls[1]!])).toEqual({
      label: "Tried to send 1 message to 1 thread",
      failedCount: 1,
    });
  });

  it("names the project tools' work instead of reusing project and browser wording", () => {
    const query = completed({ environment: "local", databaseId: "api", sql: "select 1" });
    expect(summarizeT3ToolCalls("database-query", [query]).label).toBe("Queried a database");
    expect(summarizeT3ToolCalls("database-query", [query, query, query]).label).toBe(
      "Queried databases 3 times",
    );
    expect(
      summarizeT3ToolCalls("database-schema", [
        completed({ environment: "local", databaseId: "api" }),
        completed({ environment: "local", databaseId: "api" }),
        completed({ environment: "production", databaseId: "api" }),
      ]).label,
    ).toBe("Read 2 database schemas");
    expect(summarizeT3ToolCalls("http-request", [completed({}), completed({})]).label).toBe(
      "Sent 2 HTTP requests",
    );
    expect(summarizeT3ToolCalls("workspace-discover", [completed({})]).label).toBe(
      "Read the project's workspace",
    );
  });

  it("does not confuse a child's failure or wait timeout with failure of the orchestration call", () => {
    const failedChild = { taskId: "task-1", status: "failed", summary: "command not found" };
    expect(
      summarizeT3ToolCalls("delegate", [completed({}, failedChild), completed({}, failedChild)]),
    ).toEqual({
      label: "Delegated 1 task",
      failedCount: 0,
    });
    expect(
      summarizeT3ToolCalls(
        "task-status",
        Array.from({ length: 4 }, () => completed({ taskId: "task-1" }, failedChild)),
      ).label,
    ).toBe("Checked task status 4 times");
    expect(
      summarizeT3ToolCalls("thread-wait", [
        completed({ threadId: "thread-1" }, { threadId: "thread-1", timedOut: true }),
      ]),
    ).toEqual({
      label: "Waited on 1 thread",
      failedCount: 0,
    });
  });
});
