import { useEffect, useState } from "react";

import { Tip } from "@better-judge/ui";

type Theme = "dark" | "light";

const STORAGE_KEY = "bj-theme";

const readInitialTheme = (): Theme => {
  if (typeof document === "undefined") {
    return "light";
  }
  const attr = document.documentElement.dataset["theme"];
  if (attr === "dark" || attr === "light") {
    return attr;
  }
  try {
    const saved = globalThis.localStorage.getItem(STORAGE_KEY);
    if (saved === "dark" || saved === "light") {
      return saved;
    }
  } catch {
    // Storage access can fail in restricted browser contexts.
  }
  return globalThis.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
};

const applyThemeDom = (theme: Theme): void => {
  const root = document.documentElement;
  root.dataset["theme"] = theme;
  try {
    globalThis.localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Ignore storage errors in private mode.
  }
};

const animateCircleClip = (button: HTMLButtonElement, next: Theme): void => {
  const rect = button.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const maxRadius = Math.hypot(
    Math.max(cx, globalThis.innerWidth - cx),
    Math.max(cy, globalThis.innerHeight - cy),
  );
  const startRadius = next === "dark" ? 0 : maxRadius;
  const endRadius = next === "dark" ? maxRadius : 0;
  const pseudoElement =
    next === "dark" ? "::view-transition-new(root)" : "::view-transition-old(root)";
  document.documentElement.animate(
    {
      clipPath: [
        `circle(${startRadius}px at ${cx}px ${cy}px)`,
        `circle(${endRadius}px at ${cx}px ${cy}px)`,
      ],
    },
    { duration: 420, easing: "cubic-bezier(0.23, 1, 0.32, 1)", pseudoElement },
  );
};

const runCircularTransition = async (button: HTMLButtonElement, next: Theme): Promise<void> => {
  const root = document.documentElement;
  const isReducedMotion = globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const hasViewTransition = "startViewTransition" in document && !isReducedMotion;

  if (!hasViewTransition) {
    root.dataset["themeSwitching"] = "true";
    applyThemeDom(next);
    globalThis.requestAnimationFrame(() => {
      delete root.dataset["themeSwitching"];
    });
    return;
  }

  root.dataset["themeReveal"] = next;
  const transition = document.startViewTransition(() => {
    applyThemeDom(next);
  });
  try {
    await transition.ready;
    animateCircleClip(button, next);
    await transition.finished;
  } finally {
    delete root.dataset["themeReveal"];
  }
};

const SunIcon = () => (
  <svg
    aria-hidden="true"
    fill="none"
    height={16}
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth={1.65}
    viewBox="0 0 24 24"
    width={16}
  >
    <circle cx={12} cy={12} r={4} />
    <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
  </svg>
);

const MoonIcon = () => (
  <svg
    aria-hidden="true"
    fill="none"
    height={16}
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth={1.65}
    viewBox="0 0 24 24"
    width={16}
  >
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
  </svg>
);

/** Header theme toggle with circular ViewTransition reveal matching the prototype. */
export const ThemeToggle = () => {
  const [theme, setTheme] = useState<Theme>(readInitialTheme);

  useEffect(() => {
    applyThemeDom(theme);
  }, [theme]);

  const isDark = theme === "dark";
  const nextTheme: Theme = isDark ? "light" : "dark";
  const label = isDark ? "Светлая тема" : "Тёмная тема";

  return (
    <Tip label={label}>
      <button
        aria-label={label}
        aria-pressed={isDark}
        className="bj-press hit-44 relative flex size-9 cursor-pointer items-center justify-center rounded-full text-muted transition-colors hover:bg-wash hover:text-ink"
        onClick={(event) => {
          setTheme(nextTheme);
          void runCircularTransition(event.currentTarget, nextTheme);
        }}
        type="button"
      >
        {isDark ? <SunIcon /> : <MoonIcon />}
      </button>
    </Tip>
  );
};
