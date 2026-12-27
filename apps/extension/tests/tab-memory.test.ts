import { expect, test, vi } from "vitest";

import { createOnce } from "../src/storage/once.ts";

test("a value is given once", () => {
  const take = createOnce({ login: "student" });
  expect([take(), take()]).toEqual([{ login: "student" }, undefined]);
  expect(createOnce()()).toBeUndefined();
});

test("separately injected scripts share tab notes when the browser denies sessionStorage", async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    get: () => {
      throw new DOMException("blocked", "SecurityError");
    },
  });
  try {
    const { tabMemory } = await import("../src/page/tab-memory.ts");
    tabMemory.setItem("contest", "7");
    vi.resetModules();
    const next = await import("../src/page/tab-memory.ts");
    expect(next.tabMemory.getItem("contest")).toBe("7");
  } finally {
    Reflect.deleteProperty(globalThis, "betterJudgeMemory");
    Reflect.deleteProperty(globalThis, "sessionStorage");
    if (original !== undefined) {
      Object.defineProperty(globalThis, "sessionStorage", original);
    }
    vi.resetModules();
  }
});
