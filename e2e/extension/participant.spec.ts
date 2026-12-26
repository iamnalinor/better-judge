import { expect } from "@playwright/test";

import { alice } from "../ejudge/stand-manifest";
import { action, full, problemA, signIn } from "../live/participant";
import { clickBanner, expectNoSecrets, picture, test } from "./browser";

const solution = "a, b = map(int, input().split())\nprint(a + b)\n";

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
  const opened = context.waitForEvent("page");
  await clickBanner(page);
  const app = await opened;
  app.on("console", (message) => {
    if (message.type() === "error") {
      failures.push(message.text());
    }
  });
  app.on("pageerror", (error) => {
    failures.push(error.message);
  });
  await expect(app.getByText(`Вход на ${new URL(judge).host}`)).toBeVisible();
  await picture(app, "login");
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

  await expect(app.locator(".monaco-editor .view-lines").first()).toBeVisible();
  await app.getByLabel("Загрузить файл").setInputFiles({
    name: "solution.py",
    mimeType: "text/plain",
    buffer: Buffer.from(`# ${crypto.randomUUID()}\n${solution}`),
  });
  await app
    .getByRole("button", { name: /^Запустить/u })
    .first()
    .click();
  await expect(app.locator('iframe[src$="/bj/runner/sandbox.html"]')).toBeAttached();
  const output = app.getByRole("tabpanel", { name: "Вывод запуска" });
  await expect(
    output
      .getByRole("heading", { name: "OK" })
      .or(output.locator('.bj-vtext[data-v="OK"]'))
      .first(),
  ).toBeVisible({ timeout: 40_000 });
  await picture(app, "workspace");

  let writes = 0;
  app.on("request", (request) => {
    if (action(request) === "submit-run") {
      writes += 1;
    }
  });
  await app.getByRole("button", { name: "Отправить", exact: true }).click();
  const run = app.getByRole("tabpanel", { name: /Посылки/u });
  await expect(run.locator(".bj-vtext-head").first()).toHaveAttribute("data-v", "OK", {
    timeout: 45_000,
  });
  expect(writes).toBe(1);
  await picture(app, "verdict");
  await expectNoSecrets(background, app);
  expect(failures).toEqual([]);
});
