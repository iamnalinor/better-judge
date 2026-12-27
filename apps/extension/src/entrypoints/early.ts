import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";

const readSavedTheme = (): null | string => {
  try {
    return localStorage.getItem("bej-theme");
  } catch {
    return null;
  }
};

/** Runs before the first paint, so the saved theme does not flash. Inline scripts are forbidden. */
// eslint-disable-next-line import-x/no-default-export -- WXT reads the definition from the default export.
export default defineUnlistedScript(() => {
  const root = document.documentElement;
  const saved = readSavedTheme();
  const isDark =
    saved === null ? matchMedia("(prefers-color-scheme: dark)").matches : saved === "dark";
  root.dataset["theme"] = isDark ? "dark" : "light";
  const probe = document.createElement("div");
  probe.style.cssText = "position:absolute;top:-99px;width:50px;height:50px;overflow:scroll";
  root.append(probe);
  if (probe.offsetWidth > probe.clientWidth) {
    root.dataset["scrollbars"] = "classic";
  }
  probe.remove();
});
