import { expect, type Frame, type Page } from "@playwright/test";

import { alice } from "../ejudge/stand-manifest";
import { full, problemA, signIn } from "../live/participant";
import { clickBanner, openedApp, test, uploadSolution } from "./browser";
import { openPopup, returnToSite } from "./popup";

const openProblem = async (app: Frame, { name, shortName } = problemA(full)): Promise<void> => {
  await signIn(app);
  await expect(app.getByRole("button", { name: `Выйти (${alice.login})` })).toBeVisible();
  await app.getByRole("button", { name: `${shortName} ${name}` }).click();
  await expect(app.getByRole("heading", { name, exact: true })).toBeVisible();
};

const theme = async (page: Frame | Page) =>
  await page.evaluate(() => globalThis.document.documentElement.dataset["theme"]);

/** Touches the storage that Chrome takes away from the frame, so it comes last. */
const expectBlocked = async (app: Frame): Promise<void> => {
  const answer = await app.evaluate(async () => {
    const { promise, resolve } = Promise.withResolvers<string>();
    const request = indexedDB.open("probe");
    request.addEventListener("success", () => {
      resolve("open");
    });
    request.addEventListener("error", () => {
      resolve("blocked");
    });
    return await promise;
  });
  expect(answer).toBe("blocked");
};

test.describe("with all cookies blocked", () => {
  test.use({ blockedCookies: "all" });

  test("the banner opens Better Judge, and the popup brings the site back", async ({
    background,
    context,
    judge,
  }) => {
    const url = `${judge}/cgi-bin/new-client?contest_id=${full.id}`;
    const page = await context.newPage();
    await page.goto(url);
    // The browser takes this storage away from the page of the judge itself.
    expect(
      await page.evaluate(() => {
        try {
          return globalThis.sessionStorage.getItem("probe") === null;
        } catch {
          return false;
        }
      }),
    ).toBe(false);
    await clickBanner(page);
    await openProblem(await openedApp(page));
    await returnToSite(context, background, page);
    await expect(page.locator("better-judge-banner")).toBeVisible();
    const popup = await openPopup(context, background, page);
    await expect.poll(popup.text).toContain("Открыть в Better Judge");
    await popup.click();
    await openedApp(page);
  });
});

test.describe("with third-party cookies blocked", () => {
  test.use({ blockedCookies: "third-party" });

  test("everything works and is kept while the browser blocks third-party cookies", async ({
    background: _ready,
    context,
    extensionUrl,
    judge,
  }) => {
    const page = await context.newPage();
    const failures: string[] = [];
    page.on("pageerror", (error) => {
      // The scripts of eJudge fail on its own error page, which stays under the app after a reload.
      if (error.stack?.includes(`${judge}/`) !== true) {
        failures.push(error.message);
      }
    });
    await page.goto(`${judge}/cgi-bin/new-client?contest_id=${full.id}`);
    await clickBanner(page);
    const app = await openedApp(page);
    expect(await theme(app)).toBe("light");

    const pictured = full.problems.find(({ shortName }) => shortName === "D");
    await openProblem(app, pictured);
    const image = app.getByRole("article").locator("img");
    await expect
      .poll(
        async () =>
          await image.evaluate((node) => node instanceof HTMLImageElement && node.naturalWidth > 0),
      )
      .toBe(true);

    await app
      .getByRole("button", { name: `${problemA(full).shortName} ${problemA(full).name}` })
      .click();
    const marker = await uploadSolution(app);
    await app
      .getByRole("button", { name: /^Запустить/u })
      .first()
      .click();
    const output = app.getByRole("tabpanel", { name: "Вывод запуска" });
    await expect(output.locator('.bj-vtext[data-v="OK"]').first()).toBeVisible({ timeout: 40_000 });
    await app.getByRole("button", { name: "Отправить", exact: true }).click();
    const run = app.getByRole("tabpanel", { name: /Посылки/u });
    await expect(run).toContainText(marker);
    await expect(run.locator(".bj-vtext-head").first()).toHaveAttribute("data-v", "OK", {
      timeout: 45_000,
    });
    await app.getByRole("button", { name: "Тёмная тема" }).click();
    await expect.poll(async () => await theme(app)).toBe("dark");

    await page.reload();
    const reloaded = await openedApp(page);
    await expect(reloaded.getByRole("button", { name: "Войти", exact: true })).toBeVisible();
    expect(await theme(reloaded)).toBe("dark");
    await signIn(reloaded);
    await expect(reloaded.locator(".monaco-editor .view-lines").first()).toContainText(marker);
    expect(failures).toEqual([]);

    const settings = await context.newPage();
    await settings.goto(`${extensionUrl}options.html`);
    await expect.poll(async () => await theme(settings)).toBe("dark");
    await expectBlocked(reloaded);
  });
});
