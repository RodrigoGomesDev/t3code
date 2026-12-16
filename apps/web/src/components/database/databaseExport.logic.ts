type Cell = string | null;

export interface ExportTable {
  readonly columns: ReadonlyArray<string>;
  readonly rows: ReadonlyArray<ReadonlyArray<Cell>>;
}

const csvField = (value: Cell) => {
  if (value === null) return "";
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
};

/** RFC 4180: CRLF line breaks, fields with a quote, comma or line break quoted. NULL is empty. */
export const toCsv = (table: ExportTable) =>
  [table.columns, ...table.rows].map((row) => row.map(csvField).join(",")).join("\r\n");

const markdownCell = (value: Cell) =>
  value === null
    ? "NULL"
    : value.replaceAll("\\", "\\\\").replaceAll("|", "\\|").replaceAll(/\r?\n/g, "<br>");

export const toMarkdown = (table: ExportTable) => {
  if (table.columns.length === 0) return "";
  const line = (cells: ReadonlyArray<string>) => `| ${cells.join(" | ")} |`;
  return [
    line(table.columns.map(markdownCell)),
    line(table.columns.map(() => "---")),
    ...table.rows.map((row) => line(row.map(markdownCell))),
  ].join("\n");
};

/** An array of objects keyed by column; a repeated column name keeps its last value. */
export const toJson = (table: ExportTable) =>
  JSON.stringify(
    table.rows.map((row) =>
      Object.fromEntries(table.columns.map((column, index) => [column, row[index] ?? null])),
    ),
    null,
    2,
  );

const pad = (value: number) => String(value).padStart(2, "0");

export const csvFileName = (label: string, now: Date) => {
  const slug = label
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "");
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `${slug === "" ? "query" : slug}-${stamp}.csv`;
};

/** Saves `contents` through the browser's download, as `fileName`. */
export const downloadText = (fileName: string, contents: string, type: string) =>
  downloadBlob(fileName, new Blob([contents], { type }));

export const downloadBlob = (fileName: string, blob: Blob) => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
};
