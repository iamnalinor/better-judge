import { expect, type Frame, type Page } from "@playwright/test";

import { full, problemA, signIn } from "../live/participant";
import { clickBanner, inWindow, openedApp, test, uploadSolution } from "./browser";
import { isGuarded, refuseWrites } from "./refused-writes";

const chooseProblem = async (app: Frame, letter: string) => {
  const problem = full.problems.find(({ shortName }) => shortName === letter);
  if (problem === undefined) {
    throw new Error("Missing stand problem");
  }
  await app.getByRole("button", { name: `${letter} ${problem.name}` }).click();
  await expect(app.getByRole("heading", { name: problem.name, exact: true })).toBeVisible();
};

const openEditor = async (page: Page) => {
  const app = await openedApp(page);
  await signIn(app);
  await chooseProblem(app, problemA(full).shortName);
  return app;
};

const cancelClose = async (app: Frame) => {
  await expect.poll(async () => await inWindow(app, isGuarded)).toBe(true);
  // Monaco keeps two empty live regions for screen readers; the panels of the app are what must be absent.
  await expect(app.locator('[role="alert"]:not(.monaco-alert)')).toHaveCount(0);
  const page = app.page();
  const dialog = page.waitForEvent("dialog", { timeout: 10_000 });
  await page.close({ runBeforeUnload: true });
  const prompt = await dialog;
  expect(prompt.type()).toBe("beforeunload");
  await prompt.dismiss();
  expect(page.isClosed()).toBe(false);
};

const openFlags = async (app: Frame) => {
  await app.getByRole("button", { name: /^Язык: /u }).click();
  await app
    .getByRole("button", { name: /^Аргументы компилятора: /u })
    .first()
    .click();
  return app.getByRole("textbox", { name: "Аргументы компилятора" });
};

test("a refused upload and local test guard the tab only until saved", async ({
  background,
  context,
  judge,
}) => {
  const page = await context.newPage();
  await page.goto(`${judge}/cgi-bin/new-client?contest_id=${full.id}`);
  await clickBanner(page);
  const app = await openEditor(page);
  await background.evaluate(refuseWrites, "draft");
  const marker = await uploadSolution(app);
  await cancelClose(app);
  await chooseProblem(app, "B");
  await chooseProblem(app, "A");
  const editor = app.locator(".monaco-editor .view-lines").first();
  await expect(editor).toContainText(marker);
  await background.evaluate(refuseWrites, null);
  await editor.click();
  await page.keyboard.press("Control+Home");
  await page.keyboard.insertText("#edited");
  await expect.poll(async () => await inWindow(app, isGuarded)).toBe(false);

  await background.evaluate(refuseWrites, "tests");
  await app.getByRole("button", { name: "Добавить тест" }).click();
  await app.locator("[data-test-input]").fill("31 19");
  await cancelClose(app);
  await background.evaluate(refuseWrites, null);
  await app.getByLabel("Ожидаемый вывод").fill("50");
  await expect.poll(async () => await inWindow(app, isGuarded)).toBe(false);
  const flags = await openFlags(app);
  const save = app.getByRole("button", { name: "Сохранить", exact: true });
  // The untouched form enables Save once published flags (possibly empty) have loaded.
  // Filling earlier lets that response replace the selection before Playwright inserts text.
  await expect(save).toBeEnabled();
  await flags.fill("-DBJ_RELOAD=1");
  await expect(flags).toHaveValue("-DBJ_RELOAD=1");
  await save.click();

  const dialogs: string[] = [];
  page.on("dialog", async (prompt) => {
    dialogs.push(prompt.type());
    await prompt.accept();
  });
  await page.reload();
  const reloaded = await openedApp(page);
  await chooseProblem(reloaded, problemA(full).shortName);
  expect(dialogs).toEqual([]);
  await expect(reloaded.locator(".monaco-editor .view-lines").first()).toContainText("#edited");
  await reloaded.locator('button[aria-pressed]:has(+ button[aria-label^="Удалить Тест"])').click();
  await expect(reloaded.locator("[data-test-input]")).toHaveValue("31 19");
  await expect(reloaded.getByLabel("Ожидаемый вывод")).toHaveValue("50");
  await expect(await openFlags(reloaded)).toHaveValue("-DBJ_RELOAD=1");
});

// Load the real popup document in a tab so Playwright can observe its native dialog.
// Keep the judge active while the popup inspects it, then focus the button for the click.
const returnButton = async (page: Page, extensionUrl: string) => {
  const popup = await page.context().newPage();
  await page.bringToFront();
  await popup.goto(new URL("popup.html", extensionUrl).href);
  const button = popup.getByRole("button", {
    name: "Вернуться на оригинальный eJudge",
    exact: true,
  });
  await expect(button).toBeVisible();
  await popup.bringToFront();
  return { button, popup };
};

for (const kind of ["draft", "tests", "saved"] as const) {
  test(`return from the popup after a ${kind} write`, async ({
    background,
    context,
    extensionUrl,
    judge,
  }) => {
    const page = await context.newPage();
    await page.goto(`${judge}/cgi-bin/new-client?contest_id=${full.id}`);
    await clickBanner(page);
    const app = await openEditor(page);
    if (kind !== "saved") {
      await background.evaluate(refuseWrites, kind);
    }
    const marker = await uploadSolution(app);
    if (kind === "tests") {
      await app.getByRole("button", { name: "Добавить тест" }).click();
      await app.locator("[data-test-input]").fill("31 19");
    }
    await expect.poll(async () => await inWindow(app, isGuarded)).toBe(kind !== "saved");
    const { button, popup } = await returnButton(page, extensionUrl);
    const answers: boolean[] = [];
    popup.on("dialog", async (dialog) => {
      answers.push(
        dialog.type() === "confirm" &&
          dialog.message() === "Есть несохранённые изменения. Всё равно уйти?",
      );
      if (answers.length === 1) {
        await dialog.dismiss();
      } else {
        await dialog.accept();
      }
    });
    await button.click();
    if (kind !== "saved") {
      await expect.poll(() => answers.length).toBe(1);
      expect(answers).toEqual([true]);
      await page.bringToFront();
      await expect(app.locator(".monaco-editor .view-lines").first()).toContainText(marker);
      if (kind === "tests") {
        await expect(app.locator("[data-test-input]")).toHaveValue("31 19");
      }
      expect(await inWindow(app, isGuarded)).toBe(true);
      await popup.bringToFront();
      await button.click();
    }
    await expect(page.locator("better-judge-app")).toHaveCount(0);
    await expect(page.locator('input[name="login"]')).toBeVisible();
    expect(answers).toEqual(kind === "saved" ? [] : [true, true]);
  });
}
