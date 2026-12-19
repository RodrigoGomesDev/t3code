import { useGT, useMessages } from "gt-react";
import { useState } from "react";

import { APP_ICON_VARIANTS, appIconUrl, readAppIcon, setAppIcon } from "~/lib/appIcon";
import { cn } from "~/lib/utils";

import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

/** Picks the Dock icon; only the desktop app on macOS can change it. */
export function AppIconRow() {
  const gt = useGT();
  const m = useMessages();
  const searchableSetting = useSearchableSetting();
  const [current, setCurrent] = useState(readAppIcon);
  if (!globalThis.window?.desktopBridge?.setAppIcon) return null;
  return (
    <SettingsRow
      {...searchableSetting("app-icon")}
      description={gt`The icon Kov shows in the Dock while it is open.`}
      control={
        <div role="radiogroup" aria-label={gt`App icon`} className="flex gap-2">
          {APP_ICON_VARIANTS.map((variant) => (
            <button
              key={variant.id}
              type="button"
              role="radio"
              aria-checked={current === variant.id}
              aria-label={m(variant.label)}
              onClick={() => {
                setCurrent(variant.id);
                void setAppIcon(variant.id).catch(() => undefined);
              }}
              className={cn(
                "rounded-xl p-0.5 ring-2 ring-transparent transition-shadow hover:ring-border",
                current === variant.id && "ring-primary hover:ring-primary",
              )}
            >
              <img src={appIconUrl(variant.id)} alt="" className="size-11" draggable={false} />
            </button>
          ))}
        </div>
      }
    />
  );
}
