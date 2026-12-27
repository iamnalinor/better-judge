import { expect } from "@playwright/test";

import { appUrl, clickBanner, openedApp, test } from "./browser";
import { hasLogin, savePassword, waitForAutofill } from "./password-manager";

test("a password saved in Firefox reaches the form and signs in", async ({ firefox, judge }) => {
  await savePassword(firefox, judge);
  await clickBanner(firefox, judge, async () => {
    await waitForAutofill(firefox);
  });
  await openedApp(firefox);
  await expect.poll(async () => await hasLogin(firefox)).toBe(true);
  await firefox.click("button", "Войти");
  await expect.poll(firefox.text).toContain("Результаты");
});

test("a foreign HTTP server never gets a sign-in form", async ({ extensionUrl, firefox }) => {
  await firefox.open(appUrl(extensionUrl, "http://judge.test"));
  await expect.poll(firefox.text).toContain("У judge.test нет HTTPS");
  expect(await firefox.run("return document.querySelector('input, button');")).toBeNull();
});
