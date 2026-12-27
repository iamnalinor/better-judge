import { expect } from "@playwright/test";

import { full, problemA } from "../../live/participant";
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
  const pictured = full.problems.find(({ shortName }) => shortName === "D");
  if (pictured === undefined) {
    throw new Error("Missing illustrated problem");
  }
  await firefox.click("button", `${pictured.shortName}${pictured.name}`);
  await expect
    .poll(
      async () =>
        await firefox.run("return document.querySelector('article img')?.naturalWidth > 0;"),
    )
    .toBe(true);
  const first = problemA(full);
  await firefox.click("button", `${first.shortName}${first.name}`);
  await expect
    .poll(async () => await firefox.run("return document.querySelector('h1')?.innerText;"))
    .toContain(first.name);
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
