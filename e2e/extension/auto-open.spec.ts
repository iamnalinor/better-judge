import { type BrowserContext, expect, type Page } from "@playwright/test";

import { alice } from "../ejudge/stand-manifest";
import { full, signIn } from "../live/participant";
import { expectNoSecrets, picture, test } from "./browser";
import { openPopup } from "./popup";

/** The test build treats this name of the stand as a site that opens by itself. */
const nativeSite = (judge: string): string => judge.replace("127.0.0.1", () => "native.localhost");
const signInPage = (site: string): string => `${site}/cgi-bin/new-client?contest_id=${full.id}`;

const banner = (page: Page) => page.locator("better-judge-banner");
const returnLink = (page: Page) => page.getByRole("link", { name: "Вернуться на сайт" });

const expectApp = async (page: Page): Promise<void> => {
  await expect(page).toHaveURL(/^chrome-extension:.*\/app\.html/u);
  await expect(page.getByRole("button", { name: "Войти", exact: true })).toBeVisible();
};

/** The banner comes after the script that opens Better Judge, so with it the page has settled. */
const expectOriginal = async (page: Page): Promise<void> => {
  await expect(banner(page)).toBeVisible();
  await expect(page).toHaveURL(/\/cgi-bin\/new-client/u);
};

/** The page leaves for Better Judge while it is still loading, which Playwright reports. */
const visit = async (context: BrowserContext, url: string): Promise<Page> => {
  const page = await context.newPage();
  await page.goto(url, { waitUntil: "commit" });
  return page;
};

const signInOnSite = async (page: Page, password: string): Promise<void> => {
  await page.locator('input[name="login"]').fill(alice.login);
  await page.locator('input[name="password"]').fill(password);
  await page.locator('input[type="submit"]').click();
};

test("a native site opens in the same tab and lets the user return", async ({
  background,
  context,
  judge,
}) => {
  const url = signInPage(nativeSite(judge));
  const page = await visit(context, url);
  await expectApp(page);
  await picture(page, "auto-open-login");
  await returnLink(page).click();
  await expectOriginal(page);
  expect(page.url()).toBe(url);
  await page.reload();
  await expectOriginal(page);
  await expectNoSecrets(background, page);

  // Another tab opens by itself again.
  await expectApp(await visit(context, url));
});

test("«Back» shows the original page and keeps it after a reload", async ({
  background: _ready,
  context,
  judge,
}) => {
  const page = await visit(context, signInPage(nativeSite(judge)));
  await expectApp(page);
  await page.goBack();
  await expectOriginal(page);
  await page.reload();
  await expectOriginal(page);
});

test("the way back stays inside a contest", async ({ background: _ready, context, judge }) => {
  const url = signInPage(nativeSite(judge));
  const page = await visit(context, url);
  await expectApp(page);
  await signIn(page, alice);
  await expect(page.getByRole("navigation").first()).toBeVisible();
  for (const width of [1440, 1280, 768, 390]) {
    await page.setViewportSize({ width, height: 850 });
    await expect(returnLink(page)).toBeInViewport();
  }
  await returnLink(page).click();
  await expectOriginal(page);
  expect(page.url()).toBe(url);
});

test("does not disturb a user who signs in on the site itself", async ({
  background: _ready,
  context,
  judge,
}) => {
  const site = nativeSite(judge);
  const page = await visit(context, signInPage(site));
  await expectApp(page);
  await returnLink(page).click();
  await expectOriginal(page);
  await signInOnSite(page, "wrong");
  await expect(page).toHaveTitle(/Permission denied/u);
  await page.goBack();
  await expectOriginal(page);
  await signInOnSite(page, alice.password);
  await expect(page).toHaveTitle(/Contest status/u);
  await expectOriginal(page);
  // Signing out leads to a sign-in page with the contest number.
  await page.getByRole("link", { name: /Logout/u }).click();
  await expect(page).toHaveURL(/contest_id=/u);
  await expectOriginal(page);
});

test("the popup and the settings switch it for a site", async ({
  background,
  context,
  extensionUrl,
  judge,
}) => {
  const url = signInPage(judge);
  // This host has access, but nobody has agreed to open it automatically.
  const page = await visit(context, url);
  await expectOriginal(page);
  const popup = await openPopup(context, background, page);
  await expect.poll(popup.text).toContain("Открывать автоматически");
  await popup.toggle();
  // The background needs a moment to register its script for the site.
  await expect(async () => {
    await expect(await visit(context, url)).toHaveURL(/\/app\.html/u, { timeout: 2000 });
  }).toPass();

  const settings = await context.newPage();
  await settings.goto(`${extensionUrl}options.html`);
  const toggle = settings.getByRole("checkbox", {
    name: "Открывать автоматически контесты на http://127.0.0.1",
  });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expectOriginal(await visit(context, url));
});
