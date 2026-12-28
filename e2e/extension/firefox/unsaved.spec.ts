import { expect } from "@playwright/test";

import { full, problemA } from "../../live/participant";
import {
  clickBanner,
  enterProblem,
  type Firefox,
  openedApp,
  test,
  uploadSolution,
} from "./browser";
import { control, editorContains, guard, hasPrompt } from "./unsaved";

test.use({ shouldKeepBeforeUnload: true });

const reload = async (firefox: Firefox) => {
  await firefox.leaveFrame();
  // The cover cancels page-initiated refreshes. Use Firefox's own reload command.
  await firefox.runInChrome("BrowserCommands.reload();");
};

const cancelReload = async (firefox: Firefox): Promise<void> => {
  await guard(firefox, true);
  await reload(firefox);
  await expect.poll(async () => await hasPrompt(firefox)).toBe(true);
  await firefox.command("WebDriver:DismissAlert");
  await openedApp(firefox);
  await guard(firefox, true);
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
  const first = problemA(full);
  await firefox.click("button", `${first.shortName}${first.name}`);
  await editorContains(firefox, saved);
  await firefox.click('button[aria-pressed]:has(+ button[aria-label^="Удалить Тест"])');
  expect(
    await firefox.run(
      `return document.querySelector("[data-test-input]").value === "31 19"
       && document.querySelector('textarea[id$="-expected"]').value === "50";`,
    ),
  ).toBe(true);
});
