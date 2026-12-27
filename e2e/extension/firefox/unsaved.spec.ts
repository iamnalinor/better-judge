import { expect } from "@playwright/test";

import { isGuarded, refuseWrites } from "../refused-writes";
import {
  clickBanner,
  enterProblem,
  type Firefox,
  openedApp,
  test,
  uploadSolution,
} from "./browser";

const control = async (firefox: Firefox, kind: "draft" | "tests" | null): Promise<void> => {
  await firefox.run(
    `const page = await browser.runtime.getBackgroundPage?.()
       ?? browser.extension.getViews().find((view) => view.location.pathname.includes("background"));
     if (!page) throw new Error("Missing extension background");
     (${refuseWrites.toString()})(args[0], page.wrappedJSObject ?? page);`,
    kind,
  );
};

const hasPrompt = async (firefox: Firefox): Promise<boolean> => {
  try {
    await firefox.command("WebDriver:GetAlertText");
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes("no such alert")) {
      return false;
    }
    throw error;
  }
};

const guard = async (firefox: Firefox, isActive: boolean) => {
  await expect
    .poll(async () => await firefox.run(`return (${isGuarded.toString()})(window);`))
    .toBe(isActive);
  expect(await firefox.run('return document.querySelector("[role=alert]") === null;')).toBe(true);
};

// WebDriver's navigation commands can accept beforeunload automatically. Trigger a normal reload.
const reload = async (firefox: Firefox) => {
  await firefox.leaveFrame();
  await firefox.run("requestAnimationFrame(() => location.reload());");
};

const cancelReload = async (firefox: Firefox): Promise<void> => {
  await guard(firefox, true);
  await reload(firefox);
  await expect.poll(async () => await hasPrompt(firefox)).toBe(true);
  await firefox.command("WebDriver:DismissAlert");
  await openedApp(firefox);
  await guard(firefox, true);
};

const editorContains = async (firefox: Firefox, marker: string) => {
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

test("a refused upload and local test guard the tab only until saved", async ({
  firefox,
  judge,
}) => {
  await clickBanner(firefox, judge);
  await openedApp(firefox);
  await enterProblem(firefox);
  await control(firefox, "draft");
  const marker = await uploadSolution(firefox);
  await cancelReload(firefox);
  await editorContains(firefox, marker);
  await control(firefox, null);
  const saved = await uploadSolution(firefox);
  await editorContains(firefox, saved);
  await guard(firefox, false);

  await control(firefox, "tests");
  await firefox.click('button[aria-label="Добавить тест"]');
  await firefox.type("[data-test-input]", "31 19");
  await cancelReload(firefox);
  await control(firefox, null);
  await firefox.type('textarea[id$="-expected"]', "50");
  await guard(firefox, false);

  const previous = await firefox.runInChrome(
    "return gBrowser.selectedBrowser.browsingContext.currentWindowGlobal.innerWindowId;",
  );
  await reload(firefox);
  await expect
    .poll(
      async () =>
        await firefox.runInChrome(
          "return gBrowser.selectedBrowser.browsingContext.currentWindowGlobal.innerWindowId !== args[0];",
          previous,
        ),
    )
    .toBe(true);
  expect(await hasPrompt(firefox)).toBe(false);
  await openedApp(firefox);
  await enterProblem(firefox);
  await editorContains(firefox, saved);
  await firefox.click('button[aria-pressed]:has(+ button[aria-label^="Удалить Тест"])');
  expect(
    await firefox.run(
      `return document.querySelector("[data-test-input]").value === "31 19"
       && document.querySelector('textarea[id$="-expected"]').value === "50";`,
    ),
  ).toBe(true);
});
