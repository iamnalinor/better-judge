import font from "@better-judge/app-shell/fonts/hse-sans-600.woff2?inline";

export const BANNER_FONT = "Better Judge HSE Sans";

const decode = (dataUrl: string): Uint8Array<ArrayBuffer> => {
  const text = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
  return Uint8Array.from(text, (char) => char.codePointAt(0) ?? 0);
};

/** Loaded from memory: the content security policy of the judge can forbid any font address. */
export const loadBannerFont = (page: Document): void => {
  if (typeof FontFace !== "function" || [...page.fonts].some((f) => f.family === BANNER_FONT)) {
    return;
  }
  page.fonts.add(new FontFace(BANNER_FONT, decode(font), { weight: "600" }));
};
