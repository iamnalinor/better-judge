// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { ThemeToggle } from "../src/theme-toggle.tsx";

const root = document.documentElement;

const clock = { time: 0 };
beforeEach(() => {
  clock.time += 1000;
  vi.spyOn(performance, "now").mockReturnValue(clock.time);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, "startViewTransition");
  Reflect.deleteProperty(root, "animate");
  localStorage.clear();
  delete root.dataset["theme"];
});

const stubTransition = (start: (update: () => void) => unknown): void => {
  Object.defineProperty(document, "startViewTransition", { configurable: true, value: start });
};

test("a click right after a reveal switches at once, and no finished animation is left behind", async () => {
  stubTransition((update) => {
    update();
    return { finished: Promise.resolve(), ready: Promise.resolve() };
  });
  const cancel = vi.fn<() => void>();
  const animate = vi.fn<() => unknown>(() => ({ cancel }));
  Object.defineProperty(root, "animate", { configurable: true, value: animate });
  render(<ThemeToggle />);
  fireEvent.click(screen.getByRole("button", { name: "Тёмная тема" }));
  await waitFor(() => {
    expect(cancel).toHaveBeenCalledOnce();
  });
  fireEvent.click(screen.getByRole("button", { name: "Светлая тема" }));
  expect(root.dataset["theme"]).toBe("light");
  expect(animate).toHaveBeenCalledOnce();
});

test("a click during a reveal cuts it short, and the late update keeps the last choice", async () => {
  const skipTransition = vi.fn<() => void>();
  const { promise, resolve } = Promise.withResolvers<undefined>();
  const start = vi.fn<(update: () => void) => unknown>(() => ({
    finished: promise,
    ready: promise,
    skipTransition,
  }));
  stubTransition(start);
  render(<ThemeToggle />);
  const button = screen.getByRole("button");
  fireEvent.click(button);
  // A click through the snapshot interrupts it and stops forwarding further root clicks.
  vi.spyOn(button, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 10, 40, 40));
  fireEvent.click(root, { clientX: 99, clientY: 30 });
  expect(skipTransition).not.toHaveBeenCalled();
  fireEvent.click(root, { clientX: 100, clientY: 30 });
  expect(skipTransition).toHaveBeenCalledOnce();
  start.mock.calls[0]?.[0]();
  fireEvent.click(root, { clientX: 100, clientY: 30 });
  expect(root.dataset["theme"]).toBe("light");
  fireEvent.click(button);
  expect(root.dataset["theme"]).toBe("dark");
  expect(start).toHaveBeenCalledOnce();
  resolve(undefined);
  await waitFor(() => {
    expect(root.dataset["themeReveal"]).toBeUndefined();
  });
});

test("a browser that cannot start the reveal still switches the theme", () => {
  stubTransition(() => {
    throw new Error("View transition unavailable");
  });
  render(<ThemeToggle />);
  fireEvent.click(screen.getByRole("button", { name: "Тёмная тема" }));
  expect(root.dataset["theme"]).toBe("dark");
  expect(root.dataset["themeReveal"]).toBeUndefined();
});

test.each([true, false])(
  "forwards a root click to a different toggle (header replaced: %s)",
  async (replace) => {
    const skipTransition = vi.fn();
    const pending = Promise.withResolvers<undefined>();
    const start = vi.fn<(update: () => void) => unknown>(() => ({
      ready: pending.promise,
      finished: pending.promise,
      skipTransition,
    }));
    stubTransition(start);
    const first = render(<ThemeToggle />);
    fireEvent.click(screen.getByRole("button"));
    vi.spyOn(screen.getByRole("button"), "getBoundingClientRect").mockReturnValue(
      new DOMRect(10, 10, 40, 40),
    );
    if (replace) {
      first.unmount();
    }
    const second = render(<ThemeToggle />);
    const button = within(second.container).getByRole("button");
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue(new DOMRect(200, 20, 40, 40));
    fireEvent.click(root, { clientX: 210, clientY: 30 });
    pending.reject(new Error("Skipped"));
    expect(skipTransition).toHaveBeenCalledOnce();
    expect(start).toHaveBeenCalledOnce();
    start.mock.calls[0]?.[0]();
    expect(root.dataset["theme"]).toBe("light");

    await waitFor(() => {
      expect(root.dataset["themeReveal"]).toBeUndefined();
    });
  },
);

test("switches immediately with reduced motion", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const start = vi.fn();
  stubTransition(start);
  render(<ThemeToggle />);
  fireEvent.click(screen.getByRole("button"));
  expect(root.dataset["theme"]).toBe("dark");
  expect(start).not.toHaveBeenCalled();
});
