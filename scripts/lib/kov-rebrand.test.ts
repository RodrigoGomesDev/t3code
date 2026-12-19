import { describe, expect, it } from "vite-plus/test";

import { rebrandChunk, rebrandText } from "./kov-rebrand.ts";

describe("rebrandText", () => {
  it.each([
    ["T3 Code opens when it's done.", "Kov opens when it's done."],
    ["O T3 Code vai fazer isso", "O Kov vai fazer isso"],
    ["Sign in to T3 Connect", "Sign in to Kov Connect"],
    ["Starting a T3 thread", "Starting a Kov thread"],
    ["T3's browser needs fontconfig", "Kov's browser needs fontconfig"],
    ["Die T3-Code-Desktop-App", "Die Kov-Desktop-App"],
    ["deinem T3-Connect-Konto", "deinem Kov-Connect-Konto"],
    ["T3スレッドを作成", "Kovスレッドを作成"],
  ])("renames %s", (input, expected) => {
    expect(rebrandText(input)).toBe(expected);
  });

  it.each([
    "T3 Chat",
    "Das T3-Chat-Konto",
    "T3-Mode-Limit must be a runtime mode",
    "T3-Sender-Thread",
    "[!T3-INSIGHT-",
    "Call T3.workflow(…)",
    "T3 Code (background compaction)",
    "T3 Code (Alpha)",
    "T3 Code (Dev)",
    "T3CODE_HOME",
    "t3_thread_read",
  ])("keeps %s", (input) => {
    expect(rebrandText(input)).toBe(input);
  });
});

describe("rebrandChunk", () => {
  it("renames only text, after non-ASCII text, and keeps identifiers", () => {
    const code = [
      'const ação = "ação ✓ 日本";',
      "const T3 = 1;",
      'const label = "T3 Code Web";',
      "const tpl = `Ein T3-Thread ${T3} in T3 Code`;",
      "const diff = T3 - 1;",
      'const keyed = { "5f46": ["Abra o T3 Code"] };',
    ].join("\n");
    expect(rebrandChunk(code)).toBe(
      [
        'const ação = "ação ✓ 日本";',
        "const T3 = 1;",
        'const label = "Kov Web";',
        "const tpl = `Ein Kov-Thread ${T3} in Kov`;",
        "const diff = T3 - 1;",
        'const keyed = { "5f46": ["Abra o Kov"] };',
      ].join("\n"),
    );
  });

  it("leaves a chunk without the old name alone", () => {
    expect(rebrandChunk("const a = 1;")).toBeNull();
  });
});
