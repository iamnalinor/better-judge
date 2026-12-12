import { useRef, useState, useSyncExternalStore } from "react";

import { Moon, Sun } from "@better-judge/ui";

type Theme = "dark" | "light";
const read = (): Theme => (document.documentElement.dataset["theme"] === "dark" ? "dark" : "light");
const listeners = new Set<() => void>();
const apply = (t: Theme) => {
  const root = document.documentElement;
  root.dataset["themeSwitching"] = "";
  root.dataset["theme"] = t;
  try {
    localStorage.setItem("bej-theme", t);
  } catch {
    /* ignore */
  }
  for (const l of listeners) {
    l();
  }
  requestAnimationFrame(() => requestAnimationFrame(() => delete root.dataset["themeSwitching"]));
};
export const useTheme = () =>
  useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, read);

/** As on the site (web/src/shared/layout/theme-toggle.tsx): to dark the new theme grows from the button, to light the old one shrinks into it. */
const SOFT_EDGE = 0.4;
const REVEAL_MS = 450;
const transition = { active: false };

const reveal = async (
  tr: ViewTransition,
  at: { readonly x: number; readonly y: number },
  isToDark: boolean,
) => {
  await tr.ready;
  const { x, y } = at;
  const far = Math.max(
    Math.hypot(x, y),
    Math.hypot(innerWidth - x, y),
    Math.hypot(x, innerHeight - y),
    Math.hypot(innerWidth - x, innerHeight - y),
  );
  const circle = (r: number): Keyframe => ({
    maskPosition: `${x - r}px ${y - r}px`,
    maskSize: `${2 * r}px ${2 * r}px`,
  });
  const frames = [circle(0), circle(far / (1 - SOFT_EDGE))];
  document.documentElement.animate(isToDark ? frames : frames.toReversed(), {
    duration: REVEAL_MS,
    easing: "cubic-bezier(0.455, 0.03, 0.515, 0.955)",
    fill: "both",
    pseudoElement: isToDark ? "::view-transition-new(root)" : "::view-transition-old(root)",
  });
};

const switchTheme = async (theme: Theme, x: number, y: number) => {
  if (
    transition.active ||
    typeof document.startViewTransition !== "function" ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    apply(theme);
    return;
  }
  const root = document.documentElement;
  transition.active = true;
  root.dataset["themeReveal"] = theme;
  try {
    const tr = document.startViewTransition(() => {
      apply(theme);
    });
    await Promise.allSettled([
      reveal(tr, { x, y }, theme === "dark"),
      tr.updateCallbackDone,
      tr.finished,
    ]);
  } catch {
    apply(theme);
  } finally {
    delete root.dataset["themeReveal"];
    transition.active = false;
  }
};

export const ThemeToggle = () => {
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  const switchingRef = useRef(false);
  const isDark = theme === "dark";
  return (
    <button
      aria-label={isDark ? "Светлая тема" : "Тёмная тема"}
      className="hov press relative flex size-10 flex-none items-center justify-center rounded-lg border border-rule bg-card text-ink"
      data-dark={String(isDark)}
      disabled={busy}
      onClick={async (e) => {
        // Synchronous ref guard: prevents rapid clicks from stacking overlapping startViewTransition calls.
        if (transition.active || switchingRef.current) {
          return;
        }
        switchingRef.current = true;
        setBusy(true);
        const b = e.currentTarget.getBoundingClientRect();
        try {
          await switchTheme(isDark ? "light" : "dark", b.left + b.width / 2, b.top + b.height / 2);
        } finally {
          switchingRef.current = false;
          setBusy(false);
        }
      }}
      title={isDark ? "Светлая тема" : "Тёмная тема"}
      type="button"
    >
      <Sun className="theme-icon sun" size={17} />
      <Moon className="theme-icon moon" size={17} />
    </button>
  );
};
