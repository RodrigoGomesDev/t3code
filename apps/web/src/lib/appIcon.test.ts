import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { APP_ICON_VARIANTS, appIconUrl, readAppIcon } from "./appIcon";

const stubStorage = (value: string | null) => {
  vi.stubGlobal("localStorage", { getItem: () => value, setItem: () => undefined });
};

describe("app icon", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads the saved variant", () => {
    stubStorage("claro");
    expect(readAppIcon()).toBe("claro");
  });

  it("falls back to the default for anything unknown", () => {
    stubStorage("neon");
    expect(readAppIcon()).toBe("padrao");
    stubStorage(null);
    expect(readAppIcon()).toBe("padrao");
  });

  it("points every variant at its image", () => {
    expect(APP_ICON_VARIANTS.map((variant) => appIconUrl(variant.id))).toEqual([
      "/app-icons/padrao.png",
      "/app-icons/escuro.png",
      "/app-icons/roxo.png",
      "/app-icons/claro.png",
    ]);
  });
});
