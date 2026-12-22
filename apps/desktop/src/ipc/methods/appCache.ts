// Kov: Settings > Storage shows and clears the app's own Chromium cache.
import * as Electron from "electron";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import * as DesktopIpc from "../DesktopIpc.ts";
import { CLEAR_APP_CACHE_CHANNEL, GET_APP_CACHE_SIZE_CHANNEL } from "../channels.ts";

/** Bytes in the HTTP cache of the app's windows; the preview browser has its own partitions. */
const getAppCacheSize = DesktopIpc.makeIpcMethod({
  channel: GET_APP_CACHE_SIZE_CHANNEL,
  payload: Schema.Void,
  result: Schema.Number,
  handler: Effect.fn("desktop.ipc.getAppCacheSize")(function* () {
    return yield* Effect.promise(() => Electron.session.defaultSession.getCacheSize());
  }),
});

/** Drops the HTTP and compiled-script caches; Chromium refills them as pages load again. */
const clearAppCache = DesktopIpc.makeIpcMethod({
  channel: CLEAR_APP_CACHE_CHANNEL,
  payload: Schema.Void,
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.clearAppCache")(function* () {
    const session = Electron.session.defaultSession;
    yield* Effect.promise(() => session.clearCache());
    yield* Effect.promise(() => session.clearCodeCaches({}));
  }),
});

export const installAppCache = Effect.fn("desktop.ipc.installAppCache")(function* () {
  const ipc = yield* DesktopIpc.DesktopIpc;
  yield* ipc.handle(getAppCacheSize);
  yield* ipc.handle(clearAppCache);
});
