import { msg } from "gt-react";

/** Dock icon variants; the images live in `public/app-icons/<id>.png`. */
export const APP_ICON_VARIANTS = [
  { id: "padrao", label: msg("Default") },
  { id: "escuro", label: msg("Dark") },
  { id: "roxo", label: msg("Purple") },
  { id: "claro", label: msg("Light") },
] as const;

export type AppIconVariant = (typeof APP_ICON_VARIANTS)[number]["id"];

const STORAGE_KEY = "kov:app-icon";
const DEFAULT_VARIANT: AppIconVariant = "padrao";

const isVariant = (value: string | null): value is AppIconVariant =>
  APP_ICON_VARIANTS.some((variant) => variant.id === value);

export const appIconUrl = (variant: AppIconVariant) => `/app-icons/${variant}.png`;

export function readAppIcon(): AppIconVariant {
  try {
    const stored = globalThis.localStorage?.getItem(STORAGE_KEY) ?? null;
    return isVariant(stored) ? stored : DEFAULT_VARIANT;
  } catch {
    return DEFAULT_VARIANT;
  }
}

const readAsDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result)));
    reader.addEventListener("error", () => reject(reader.error));
    reader.readAsDataURL(blob);
  });

/** Sends the variant's image to the desktop host, which puts it in the Dock. */
async function showAppIcon(variant: AppIconVariant): Promise<void> {
  const setAppIcon = globalThis.window?.desktopBridge?.setAppIcon;
  if (!setAppIcon) return;
  const response = await fetch(appIconUrl(variant));
  if (!response.ok) return;
  await setAppIcon({ image: await readAsDataUrl(await response.blob()) });
}

export async function setAppIcon(variant: AppIconVariant): Promise<void> {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, variant);
  } catch {
    // Storage can be blocked; the icon still changes for this session.
  }
  await showAppIcon(variant);
}

/** At startup: the bundle already shows the default, so only another choice needs sending. */
export function applySavedAppIcon(): void {
  const variant = readAppIcon();
  if (variant === DEFAULT_VARIANT) return;
  void showAppIcon(variant).catch(() => undefined);
}
