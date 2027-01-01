// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";

import { showBanner } from "../src/page/banner.ts";

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

test("a hidden password form before the real login does not hide an overlap", () => {
  document.body.innerHTML =
    '<form hidden><input type="password"></form><form><input type="password"></form>';
  const visible = document.forms[1];
  if (visible === undefined) {
    throw new Error("Missing form");
  }
  const measure = vi.fn(() => new DOMRect(0, 0, 320, 400));
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this === visible) {
      return measure();
    }
    return this.tagName === "BETTER-JUDGE-BANNER" ? new DOMRect(10, 10, 200, 40) : new DOMRect();
  });

  const banner = showBanner(document, sessionStorage, { onOpen: vi.fn(), locale: "ru" });
  try {
    expect(document.querySelector<HTMLElement>("better-judge-banner")?.style.position).toBe(
      "absolute",
    );
    expect(measure).toHaveBeenCalledOnce();
  } finally {
    banner?.remove();
  }
});
