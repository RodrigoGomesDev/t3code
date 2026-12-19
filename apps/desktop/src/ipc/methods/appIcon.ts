import * as Electron from "electron";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as HostProcess from "@t3tools/shared/HostProcess";

import * as DesktopIpc from "../DesktopIpc.ts";
import { SET_APP_ICON_CHANNEL } from "../channels.ts";

// A 512 px PNG of the chosen icon; the web app holds the variants.
const AppIcon = Schema.Struct({
  image: Schema.String.check(
    Schema.isMaxLength(2_000_000),
    Schema.isPattern(/^data:image\/png;base64,[a-z0-9+/]+={0,2}$/i),
  ),
});

/** Puts the image in the Dock; returns what went wrong, if anything. */
function showDockIcon(image: string): unknown {
  try {
    const icon = Electron.nativeImage.createFromDataURL(image);
    if (!icon.isEmpty()) Electron.app.dock?.setIcon(icon);
    return undefined;
  } catch (error) {
    return error;
  }
}

/**
 * Shows the icon the person picked in the Dock while the app runs. The bundle keeps its own icon,
 * so Finder and a closed app still show the default one.
 */
export const installAppIcon = Effect.fn("desktop.ipc.installAppIcon")(function* () {
  const ipc = yield* DesktopIpc.DesktopIpc;
  const platform = yield* HostProcess.Platform;
  yield* ipc.handle(
    DesktopIpc.makeIpcMethod({
      channel: SET_APP_ICON_CHANNEL,
      payload: AppIcon,
      result: Schema.Void,
      handler: Effect.fn("desktop.ipc.setAppIcon")(function* ({ image }) {
        if (platform !== "darwin") return;
        const failure = showDockIcon(image);
        if (failure !== undefined)
          yield* Effect.logWarning("Could not change the app icon", failure);
      }),
    }),
  );
});
