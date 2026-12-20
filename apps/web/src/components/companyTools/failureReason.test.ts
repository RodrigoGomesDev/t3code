import { Cause } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { failureReason } from "./failureReason";

describe("failureReason", () => {
  it("reads the server's message", () => {
    const cause = Cause.fail({ _tag: "WorkspaceToolsError", message: "AWS: token expired." });
    expect(failureReason({ cause })).toBe("AWS: token expired.");
  });

  it("has no reason without a message", () => {
    expect(failureReason({ cause: Cause.fail({ _tag: "Other" }) })).toBeNull();
  });
});
