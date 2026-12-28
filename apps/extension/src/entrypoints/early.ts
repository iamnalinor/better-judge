import { browser } from "@wxt-dev/browser";
import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";

import { APP_PREFIX, THEME_KEY } from "../domain/app-keys.ts";
import { readSavedTheme } from "../storage/app-storage.ts";

const applyTheme = (saved: unknown): void => {
  const isDark =
    saved === "dark" || (saved !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset["theme"] = isDark ? "dark" : "light";
};

const updateCache = (theme: unknown): void => {
  applyTheme(theme);
  try {
    if (theme === "light" || theme === "dark") {
      localStorage.setItem(THEME_KEY, theme);
    } else {
      localStorage.removeItem(THEME_KEY);
    }
  } catch {
    // A denied cache must not prevent the saved theme from taking effect.
  }
};

/** Only popup and options use the native cache. The app installs its own storage before render. */
const followTheme = async (): Promise<void> => {
  const state = { hasChanged: false };
  const key = APP_PREFIX + THEME_KEY;
  browser.storage.local.onChanged.addListener((changes) => {
    const change = changes[key];
    if (change === undefined) {
      return;
    }

    state.hasChanged = true;
    updateCache(change.newValue);
  });
  try {
    const saved = await readSavedTheme(browser);
    if (!state.hasChanged) {
      updateCache(saved);
    }
  } catch {
    // Keep the first paint if the browser cannot read the saved preference.
  }
};

/** Runs before the first paint, so the saved theme does not flash. Inline scripts are forbidden. */
// eslint-disable-next-line import-x/no-default-export -- WXT reads the definition from the default export.
export default defineUnlistedScript(() => {
  applyTheme(null);
  if (["/popup.html", "/options.html", "/welcome.html"].includes(location.pathname)) {
    try {
      applyTheme(localStorage.getItem(THEME_KEY));
    } catch {
      // The first paint uses the system theme.
    }
    void followTheme();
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
