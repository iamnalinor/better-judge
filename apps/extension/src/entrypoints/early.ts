import { browser } from "@wxt-dev/browser";
import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";

import { THEME_KEY } from "../domain/app-keys.ts";
import { readSavedTheme } from "../storage/app-storage.ts";

const applyTheme = (saved: null | string): void => {
  const isDark =
    saved === null ? matchMedia("(prefers-color-scheme: dark)").matches : saved === "dark";
  document.documentElement.dataset["theme"] = isDark ? "dark" : "light";
};

/** The storage of the extension answers too late for the first paint, so the page keeps a copy. */
const updateTheme = async (): Promise<void> => {
  const saved = await readSavedTheme(browser);
  if (saved === undefined || saved === localStorage.getItem(THEME_KEY)) {
    return;
  }
  localStorage.setItem(THEME_KEY, saved);
  applyTheme(saved);
};

/** Runs before the first paint, so the saved theme does not flash. Inline scripts are forbidden. */
// eslint-disable-next-line import-x/no-default-export -- WXT reads the definition from the default export.
export default defineUnlistedScript(() => {
  if (globalThis.parent === globalThis.self) {
    applyTheme(localStorage.getItem(THEME_KEY));
    void updateTheme();
  } else {
    // Chrome may forbid `localStorage` in a frame. The app sets the saved theme before it appears.
    applyTheme(null);
  }
  const root = document.documentElement;
  const probe = document.createElement("div");
  probe.style.cssText = "position:absolute;top:-99px;width:50px;height:50px;overflow:scroll";
  root.append(probe);
  if (probe.offsetWidth > probe.clientWidth) {
    root.dataset["scrollbars"] = "classic";
  }
  probe.remove();
});
