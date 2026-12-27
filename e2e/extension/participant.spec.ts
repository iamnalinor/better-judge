import { expect } from "@playwright/test";

import { ISOLATED, sandboxAccess } from "./isolation";
import { alice } from "../ejudge/stand-manifest";
import { action, full, problemA, signIn } from "../live/participant";
import { clickBanner, expectNoSecrets, openedApp, picture, test, uploadSolution } from "./browser";
import { ISOLATED, sandboxAccess } from "./isolation";

test("opens a contest from the banner and gets a verdict", async ({
  background,
  context,
  judge,
}) => {
  const failures: string[] = [];
  const page = await context.newPage();
  await page.goto(`${judge}/cgi-bin/new-client?contest_id=${full.id}`);
  await expect(page.locator("better-judge-banner")).toBeVisible();
  await picture(page, "banner");
  await clickBanner(page);
  const app = await openedApp(page);
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().includes("data:text/plain,better-judge-csp-probe")) {
      failures.push(message.text());
    }
  });
  page.on("pageerror", (error) => {
    failures.push(error.message);
  });
  await expect(app.getByRole("heading", { name: `Вход на ${new URL(judge).host}` })).toBeVisible();
  await picture(page, "login");
  const tokens = new Set<string>();
  page.on("request", (request) => {
    const body = new URLSearchParams(request.postData() ?? "");
    for (const key of ["SID", "EJSID"]) {
      const token = body.get(key);
      if (token) {
        tokens.add(token);
      }
    }
  });
  await signIn(app);
  await expect(app.getByRole("button", { name: `Выйти (${alice.login})` })).toBeVisible();
  // The app opens the first unsolved problem, which depends on earlier runs of the suite.
  await app
    .getByRole("button", { name: `${problemA(full).shortName} ${problemA(full).name}` })
    .click();
  await expect(app.getByRole("heading", { name: problemA(full).name, exact: true })).toBeVisible();
  for (const problem of full.problems) {
    await expect(
      app.getByRole("button", { name: `${problem.shortName} ${problem.name}` }),
    ).toBeVisible();
  }

  const marker = await uploadSolution(app);
  await app
    .getByRole("button", { name: /^Запустить/u })
    .first()
    .click();
  await expect(app.locator('iframe[src$="/bj/runner/sandbox.html"]')).toBeAttached();
  // Each Python test gets a new sandbox, and none is left after the last one.
  await expect(async () => {
    const sandbox = app
      .childFrames()
      .find((frame) => frame.url().endsWith("/bj/runner/sandbox.html"));
    expect(await sandbox?.evaluate(sandboxAccess)).toEqual(ISOLATED);
  }).toPass({ timeout: 40_000 });
  const output = app.getByRole("tabpanel", { name: "Вывод запуска" });
  await expect(
    output
      .getByRole("heading", { name: "OK" })
      .or(output.locator('.bj-vtext[data-v="OK"]'))
      .first(),
  ).toBeVisible({ timeout: 40_000 });
  const sandbox = app.childFrames().find((frame) => frame.url().endsWith("/bj/runner/sandbox.html"));
  if (sandbox === undefined) {
    throw new Error("Missing runner sandbox");
  }
  expect(await sandbox.evaluate(sandboxAccess)).toEqual(ISOLATED);
  await picture(page, "workspace");

  let writes = 0;
  page.on("request", (request) => {
    if (action(request) === "submit-run") {
      writes += 1;
    }
  });
  await app.getByRole("button", { name: "Отправить", exact: true }).click();
  const run = app.getByRole("tabpanel", { name: /Посылки/u });
  await expect(run).toContainText(marker);
  await expect(run.locator(".bj-vtext-head").first()).toHaveAttribute("data-v", "OK", {
    timeout: 45_000,
  });
  expect(writes).toBe(1);
  await picture(page, "verdict");
  expect(tokens.size).toBeGreaterThanOrEqual(2);
  await expectNoSecrets(background, app, [...tokens]);
  expect(failures).toEqual([]);
});
