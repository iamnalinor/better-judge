import { useRef, useSyncExternalStore } from "react";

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
/** Clicks closer than this switch at once: snapshots of the whole page in a row are heavy. */
const REST_MS = 850;

type Point = { readonly x: number; readonly y: number };

const centerOf = (element: HTMLElement): Point => {
  const box = element.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
};

const circle = ({ x, y }: Point, radius: number): Keyframe => ({
  maskPosition: `${x - radius}px ${y - radius}px`,
  maskSize: `${2 * radius}px ${2 * radius}px`,
});

const reveal = async (
  transition: ViewTransition,
  origin: Point,
  isToDark: boolean,
): Promise<Animation> => {
  await transition.ready;
  const { x, y } = origin;
  const far = Math.max(
    Math.hypot(x, y),
    Math.hypot(innerWidth - x, y),
    Math.hypot(x, innerHeight - y),
    Math.hypot(innerWidth - x, innerHeight - y),
  );
  const frames = [circle(origin, 0), circle(origin, far / (1 - SOFT_EDGE))];
  return document.documentElement.animate(isToDark ? frames : frames.toReversed(), {
    duration: REVEAL_MS,
    easing: "cubic-bezier(0.455, 0.03, 0.515, 0.955)",
    fill: "both",
    pseudoElement: isToDark ? "::view-transition-new(root)" : "::view-transition-old(root)",
  });
};

const opposite = (theme: Theme): Theme => (theme === "dark" ? "light" : "dark");

const canReveal = (): boolean =>
  typeof document.startViewTransition === "function" &&
  !matchMedia("(prefers-reduced-motion: reduce)").matches;

const startReveal = (theme: Theme, update: () => void): undefined | ViewTransition => {
  const root = document.documentElement;
  root.dataset["themeReveal"] = theme;
  try {
    return document.startViewTransition(update);
  } catch {
    delete root.dataset["themeReveal"];
    return undefined;
  }
};

const playReveal = async (
  transition: ViewTransition,
  origin: Point,
  isToDark: boolean,
): Promise<void> => {
  const [animation] = await Promise.allSettled([
    reveal(transition, origin, isToDark),
    transition.updateCallbackDone,
    transition.finished,
  ]);
  // With `fill` it outlives its snapshot: the page would collect one more with every switch.
  if (animation.status === "fulfilled") {
    animation.value.cancel();
  }
  delete document.documentElement.dataset["themeReveal"];
};

/** While the snapshot lies over the page, a click on the button lands on the root: hand it over. */
const passClicksTo = (button: HTMLElement): (() => void) => {
  const root = document.documentElement;
  const onClick = ({ clientX, clientY, target }: MouseEvent): void => {
    const { bottom, left, right, top } = button.getBoundingClientRect();
    const isInside = clientX >= left && clientX <= right && clientY >= top && clientY <= bottom;
    if (target === root && isInside) {
      button.click();
    }
  };
  root.addEventListener("click", onClick);
  return () => {
    root.removeEventListener("click", onClick);
  };
};

/** One click, one switch: a click during a reveal cuts it short, and one soon after another plays none. */
const useSwitchTheme = (theme: Theme) => {
  const runningRef = useRef<ViewTransition>(undefined);
  // The theme of the last click: a transition takes its snapshot, and calls the update, later.
  const chosenRef = useRef<Theme>(theme);
  const lastClickRef = useRef(-Infinity);

  const begin = (isRested: boolean): undefined | ViewTransition =>
    isRested && canReveal()
      ? startReveal(chosenRef.current, () => {
          apply(chosenRef.current);
        })
      : undefined;

  return async (button: HTMLElement): Promise<void> => {
    const now = performance.now();
    const isRested = now - lastClickRef.current > REST_MS;
    lastClickRef.current = now;
    const running = runningRef.current;
    chosenRef.current = opposite(running === undefined ? theme : chosenRef.current);
    running?.skipTransition();
    const started = running === undefined ? begin(isRested) : undefined;
    if (started === undefined) {
      apply(chosenRef.current);
      return;
    }
    runningRef.current = started;
    const stopPassing = passClicksTo(button);
    await playReveal(started, centerOf(button), chosenRef.current === "dark");
    stopPassing();
    runningRef.current = undefined;
  };
};

export const ThemeToggle = () => {
  const theme = useTheme();
  const switchTheme = useSwitchTheme(theme);
  const isDark = theme === "dark";
  return (
    <button
      aria-label={isDark ? "Светлая тема" : "Тёмная тема"}
      className="hov press relative flex size-10 flex-none items-center justify-center rounded-lg border border-rule bg-card text-ink"
      data-dark={String(isDark)}
      onClick={async (event) => {
        await switchTheme(event.currentTarget);
      }}
      title={isDark ? "Светлая тема" : "Тёмная тема"}
      type="button"
    >
      <Sun className="theme-icon sun" size={17} />
      <Moon className="theme-icon moon" size={17} />
    </button>
  );
};
