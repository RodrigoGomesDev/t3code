import { describe, expect, it } from "vite-plus/test";

import { csvFileName, toCsv, toJson, toMarkdown } from "./databaseExport.logic";

const table = {
  columns: ["id", "note"],
  rows: [
    ["1", 'say "hi", then\nleave'],
    ["2", null],
    ["3", "a|b"],
  ],
};

describe("databaseExport", () => {
  it("quotes CSV fields per RFC 4180 and leaves NULL empty", () => {
    expect(toCsv(table)).toBe('id,note\r\n1,"say ""hi"", then\nleave"\r\n2,\r\n3,a|b');
  });

  it("writes a Markdown table that keeps pipes and line breaks inside cells", () => {
    expect(toMarkdown(table)).toBe(
      [
        "| id | note |",
        "| --- | --- |",
        '| 1 | say "hi", then<br>leave |',
        "| 2 | NULL |",
        "| 3 | a\\|b |",
      ].join("\n"),
    );
    expect(toMarkdown({ columns: [], rows: [] })).toBe("");
  });

  it("writes JSON as an array of objects with null for NULL", () => {
    expect(JSON.parse(toJson(table))).toEqual([
      { id: "1", note: 'say "hi", then\nleave' },
      { id: "2", note: null },
      { id: "3", note: "a|b" },
    ]);
  });

  it("names the CSV file after the source and the time", () => {
    expect(csvFileName("My Repo / main", new Date(2026, 0, 2, 3, 4, 5))).toBe(
      "my-repo-main-20260102-030405.csv",
    );
    expect(csvFileName("", new Date(2026, 0, 2, 3, 4, 5))).toBe("query-20260102-030405.csv");
  });
});
