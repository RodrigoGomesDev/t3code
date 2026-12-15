import { createFileRoute } from "@tanstack/react-router";

import { CompanyToolsPage } from "../components/companyTools/CompanyToolsPage";

export interface CompanyToolsSearch {
  readonly env?: string | undefined;
  readonly project?: string | undefined;
}

const param = (value: unknown) =>
  typeof value === "string" && value.trim() !== "" ? value.trim().slice(0, 200) : undefined;

export const Route = createFileRoute("/_chat/tools")({
  validateSearch: (raw: Record<string, unknown>): CompanyToolsSearch => ({
    env: param(raw.env),
    project: param(raw.project),
  }),
  component: CompanyToolsPage,
});
