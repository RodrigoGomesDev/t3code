// Kov fork: renames the product in the bundled output, after GT has hashed the source text, so
// sources stay mergeable and translations still resolve. Only string literals and template text
// change, never code or identifiers.
import { parseAst } from "vite-plus";

/** The words that must stay: another product, wire names and script APIs. */
const KEEP_AFTER_T3 = String.raw`(?![ -]?Chat\b)(?!-[A-Z]{2,})(?!-[A-Z][A-Za-z]*-)(?!\.[a-z])(?! Code \((?:background compaction|Alpha|Dev)\))`;

const RULES: ReadonlyArray<readonly [RegExp, string]> = [
  // "T3 Code", "T3-Code-App" (German compounds). Names already on disk stay: Claude sessions
  // are recognized by the background compaction title, and the desktop finds older profile
  // folders by the Alpha and Dev names.
  [/\bT3([ -])Code\b(?! \((?:background compaction|Alpha|Dev)\))/g, "Kov"],
  [/\bT3(?=[ -]Connect\b)/g, "Kov"],
  // The product on its own: "a T3 thread", "T3's browser", "T3-Threads", "T3スレッド".
  [new RegExp(String.raw`\bT3\b${KEEP_AFTER_T3}`, "g"), "Kov"],
];

export function rebrandText(text: string): string {
  if (!text.includes("T3")) return text;
  let result = text;
  for (const [pattern, replacement] of RULES) result = result.replace(pattern, replacement);
  return result;
}

interface Range {
  readonly start: number;
  readonly end: number;
}

function collectTextRanges(node: unknown, ranges: Range[]): void {
  if (Array.isArray(node)) {
    for (const child of node) collectTextRanges(child, ranges);
    return;
  }
  if (node === null || typeof node !== "object") return;
  const record = node as Record<string, unknown>;
  const type = record.type;
  if (
    (type === "Literal" && typeof record.value === "string") ||
    type === "TemplateElement" ||
    type === "JSXText"
  ) {
    ranges.push({ start: record.start as number, end: record.end as number });
    return;
  }
  for (const key in record) {
    if (key === "loc" || key === "range") continue;
    const value = record[key];
    if (value !== null && typeof value === "object") collectTextRanges(value, ranges);
  }
}

/** Renames inside the string literals and template text of one bundled chunk. */
export function rebrandChunk(code: string): string | null {
  if (!code.includes("T3")) return null;
  const ranges: Range[] = [];
  collectTextRanges(parseAst(code), ranges);
  ranges.sort((left, right) => left.start - right.start);
  let output = "";
  let cursor = 0;
  let changed = false;
  for (const { start, end } of ranges) {
    if (start < cursor) continue;
    const original = code.slice(start, end);
    const renamed = rebrandText(original);
    if (renamed === original) continue;
    output += code.slice(cursor, start) + renamed;
    cursor = end;
    changed = true;
  }
  return changed ? output + code.slice(cursor) : null;
}

export function kovRebrandPlugin() {
  return {
    name: "kov:rebrand",
    renderChunk(code: string) {
      const renamed = rebrandChunk(code);
      return renamed === null ? null : { code: renamed, map: null };
    },
  };
}
