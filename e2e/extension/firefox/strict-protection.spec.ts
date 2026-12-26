import { expect } from "@playwright/test";

import {
  clickBanner,
  enterProblem,
  openedApp,
  signIn,
  submitAndWait,
  test,
  uploadSolution,
} from "./browser";

test.use({ isStrict: true });

test("everything works and is kept under the strict protection", async ({ firefox, judge }) => {
  await clickBanner(firefox, judge);
  await openedApp(firefox);
  await enterProblem(firefox);
  await firefox.click("button", "DStatement formats");
  await expect
    .poll(
      async () =>
        await firefox.run("return document.querySelector('article img')?.naturalWidth > 0;"),
    )
    .toBe(true);
  await firefox.click("button", "AA+B");
  await expect
    .poll(async () => await firefox.run("return document.querySelector('h1')?.innerText;"))
    .toContain("A+B");
  const marker = await uploadSolution(firefox);
  await firefox.click("button", "Запустить");
  await expect
    .poll(
      async () =>
        await firefox.run(
          `return [...document.querySelectorAll("[role=tabpanel]")]
             .find((e) => e.innerText.includes("Получено"))?.innerText.trim().slice(0, 2);`,
        ),
      { timeout: 40_000 },
    )
    .toBe("OK");
  await submitAndWait(firefox, marker);
  await firefox.click('button[aria-label="Тёмная тема"]');

  await firefox.leaveFrame();
  await firefox.command("WebDriver:Refresh");
  await openedApp(firefox);
  await expect.poll(firefox.text).toContain("Войти");
  expect(await firefox.run("return document.documentElement.dataset.theme;")).toBe("dark");
  await signIn(firefox);
  await expect
    .poll(async () => await firefox.run("return document.querySelector('.view-lines')?.innerText;"))
    .toContain(marker);
});
