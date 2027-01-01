import { expect } from "@playwright/test";

import { test } from "./browser";

test.use({ browserLocale: "en-US" });

test("detects English, syncs live switches across extension pages, fits 320px popup, and persists after reload", async ({
  context,
  extensionUrl,
}) => {
  const welcome = await context.newPage();
  await welcome.goto(`${extensionUrl}welcome.html`);
  await expect(welcome.getByRole("radio", { name: /Prompt on any eJudge site/u })).toBeChecked();

  const popup = await context.newPage();
  await popup.setViewportSize({ width: 320, height: 480 });
  await popup.goto(`${extensionUrl}popup.html`);
  await expect(popup.getByRole("button", { name: "Interface language: English" })).toBeVisible();
  const doesFitEnglish = await popup.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  );
  expect(doesFitEnglish).toBe(true);

  const options = await context.newPage();
  await options.goto(`${extensionUrl}options.html`);
  await options.getByRole("button", { name: "Interface language: English" }).click();
  await options.getByRole("menuitemradio", { name: "Русский" }).click();

  await expect(options.getByRole("button", { name: "Язык интерфейса: Русский" })).toBeVisible();
  await expect(welcome.getByRole("radio", { name: /Предлагать на любом eJudge/u })).toBeVisible();
  await expect(popup.getByRole("button", { name: "Язык интерфейса: Русский" })).toBeVisible();
  const doesFitRussian = await popup.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  );
  expect(doesFitRussian).toBe(true);

  await options.reload();
  await expect(options.getByRole("button", { name: "Язык интерфейса: Русский" })).toBeVisible();
});
