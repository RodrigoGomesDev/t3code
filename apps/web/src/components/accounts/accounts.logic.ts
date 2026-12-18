import type { AccountStatus, AccountsOverview } from "@t3tools/contracts";

export interface AccountLinkItem {
  /** Stable across refetches: group, position and URL. */
  readonly key: string;
  readonly group: "project" | "personal";
  /** The preset's own name; null leaves the fallback to the caller. */
  readonly presetName: string | null;
  readonly label: string;
  readonly url: string;
  readonly chromeProfile: string | null;
}

/** Every web link a project offers: its own preset's first, then the personal ones. */
export function accountLinkItems(overview: AccountsOverview | null): AccountLinkItem[] {
  if (overview === null) return [];
  const items: AccountLinkItem[] = [];
  for (const group of ["project", "personal"] as const) {
    const preset = overview[group];
    if (preset === null) continue;
    preset.web.forEach((link, index) => {
      items.push({
        key: `${group}:${index}:${link.url}`,
        group,
        presetName: preset.name,
        label: link.label,
        url: link.url,
        chromeProfile: link.chromeProfile,
      });
    });
  }
  return items;
}

export function accountStatusVariant(status: AccountStatus): "success" | "warning" | "error" {
  switch (status) {
    case "ok":
      return "success";
    case "missing":
      return "warning";
    case "not-found":
      return "error";
  }
}
