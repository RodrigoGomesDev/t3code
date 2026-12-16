import JSZip from "jszip";
import { describe, expect, it } from "vite-plus/test";

import {
  columnName,
  isSafeNumber,
  sheetName,
  sheetXml,
  toXlsx,
  xlsxFileName,
} from "./databaseXlsx.logic";

const table = {
  columns: ["id", "cpf", "note"],
  rows: [
    ["1", "01234567890", 'a < b & "c"'],
    ["12345678901234567", "2.5", null],
  ],
};

describe("databaseXlsx", () => {
  it("keeps only exact numbers as numbers", () => {
    expect(isSafeNumber("42")).toBe(true);
    expect(isSafeNumber("-3.25")).toBe(true);
    expect(isSafeNumber("0")).toBe(true);
    expect(isSafeNumber("007")).toBe(false);
    expect(isSafeNumber("12345678901234567")).toBe(false);
    expect(isSafeNumber("1e5")).toBe(false);
    expect(isSafeNumber("")).toBe(false);
  });

  it("names columns like Excel", () => {
    expect([0, 25, 26, 51, 52, 701, 702].map(columnName)).toEqual([
      "A",
      "Z",
      "AA",
      "AZ",
      "BA",
      "ZZ",
      "AAA",
    ]);
  });

  it("writes a bold header, numbers, escaped text and skips NULL", () => {
    const xml = sheetXml(table);
    expect(xml).toContain(
      '<c r="A1" t="inlineStr" s="1"><is><t xml:space="preserve">id</t></is></c>',
    );
    expect(xml).toContain('<c r="A2"><v>1</v></c>');
    expect(xml).toContain(
      '<c r="B2" t="inlineStr"><is><t xml:space="preserve">01234567890</t></is></c>',
    );
    expect(xml).toContain("a &lt; b &amp; &quot;c&quot;");
    expect(xml).toContain(
      '<c r="A3" t="inlineStr"><is><t xml:space="preserve">12345678901234567</t></is></c>',
    );
    expect(xml).toContain('<c r="B3"><v>2.5</v></c>');
    expect(xml).not.toContain('r="C3"');
    expect(xml).toContain('state="frozen"');
  });

  it("builds a workbook a spreadsheet app can open", async () => {
    const blob = await toXlsx(table, "users: active/today");
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    expect(Object.keys(zip.files).toSorted()).toEqual(
      [
        "[Content_Types].xml",
        "_rels/",
        "_rels/.rels",
        "xl/",
        "xl/_rels/",
        "xl/_rels/workbook.xml.rels",
        "xl/styles.xml",
        "xl/workbook.xml",
        "xl/worksheets/",
        "xl/worksheets/sheet1.xml",
      ].toSorted(),
    );
    expect(await zip.file("xl/workbook.xml")!.async("string")).toContain(
      'name="users  active today"',
    );
  });

  it("names the sheet and the file", () => {
    expect(sheetName("")).toBe("Result");
    expect(sheetName("x".repeat(40))).toHaveLength(31);
    expect(xlsxFileName("query-20261216-062300.csv")).toBe("query-20261216-062300.xlsx");
  });
});
