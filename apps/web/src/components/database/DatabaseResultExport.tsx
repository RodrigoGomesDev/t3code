import { T, useGT } from "gt-react";
import { CopyIcon, DownloadIcon } from "lucide-react";

import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";

import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import {
  csvFileName,
  downloadText,
  type ExportTable,
  toCsv,
  toJson,
  toMarkdown,
} from "./databaseExport.logic";

export function DatabaseResultExport(props: { table: ExportTable; name: string }) {
  const gt = useGT();
  const { copyToClipboard } = useCopyToClipboard<void>({
    onCopy: () => toastManager.add({ type: "success", title: gt`Copied to the clipboard` }),
    onError: () => toastManager.add({ type: "error", title: gt`Could not copy to the clipboard` }),
  });

  return (
    <div className="ml-auto flex items-center gap-0.5">
      <Button
        size="xs"
        variant="ghost-muted"
        onClick={() => copyToClipboard(toCsv(props.table), undefined)}
      >
        <CopyIcon />
        <T>Copy CSV</T>
      </Button>
      <Button
        size="xs"
        variant="ghost-muted"
        onClick={() => copyToClipboard(toMarkdown(props.table), undefined)}
      >
        <CopyIcon />
        <T>Copy Markdown</T>
      </Button>
      <Button
        size="xs"
        variant="ghost-muted"
        onClick={() => copyToClipboard(toJson(props.table), undefined)}
      >
        <CopyIcon />
        <T>Copy JSON</T>
      </Button>
      <Button
        size="xs"
        variant="ghost-muted"
        onClick={() =>
          downloadText(
            csvFileName(props.name, new Date()),
            toCsv(props.table),
            "text/csv;charset=utf-8",
          )
        }
      >
        <DownloadIcon />
        <T>Download CSV</T>
      </Button>
    </div>
  );
}
