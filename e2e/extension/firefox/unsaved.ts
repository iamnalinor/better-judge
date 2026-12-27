import { expect } from "@playwright/test";
import { z } from "zod";

import type { Firefox } from "./browser";

import { isGuarded, refuseWrites } from "../refused-writes";
import { runInExtension } from "./extension-page";

export const control = async (firefox: Firefox, kind: "draft" | "tests" | null): Promise<void> => {
  await runInExtension(
    firefox,
    `const page = await browser.runtime.getBackgroundPage();
     if (!page) throw new Error("Missing extension background");
     (${refuseWrites.toString()})(args[0], page.wrappedJSObject ?? page);`,
    kind,
  );
  await firefox.enterFrame("better-judge-app");
};

export const hasPrompt = async (firefox: Firefox, expected?: string): Promise<boolean> => {
  try {
    const reply = await firefox.command("WebDriver:GetAlertText");
    if (expected === undefined) {
      return true;
    }
    const result = z.object({ value: z.string() }).safeParse(reply);
    return (result.success ? result.data.value : reply) === expected;
  } catch (error) {
    if (error instanceof Error && error.message.includes("no such alert")) {
      return false;
    }
    throw error;
  }
};

export const guard = async (firefox: Firefox, isActive: boolean) => {
  await expect
    .poll(async () => await firefox.run(`return (${isGuarded.toString()})(window);`))
    .toBe(isActive);
  expect(
    await firefox.run('return document.querySelector("[role=alert]:not(.monaco-alert)") === null;'),
  ).toBe(true);
};

export const editorContains = async (firefox: Firefox, marker: string) => {
  await expect
    .poll(
      async () =>
        await firefox.run(
          'return document.querySelector(".view-lines")?.innerText.includes(args[0]);',
          marker,
        ),
    )
    .toBe(true);
};
