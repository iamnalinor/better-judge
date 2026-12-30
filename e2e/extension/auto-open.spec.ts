import { type BrowserContext, expect, type Page, type Worker } from "@playwright/test";

import { alice } from "../ejudge/stand-manifest";
import { fillPassword, full, minimal, problemA, signIn } from "../live/participant";
import { isAccountIsolated } from "./account-isolation";
import { clickBanner, expectNoSecrets, openedApp, picture, test } from "./browser";
import { showAppInFrame, startFramingSite, startStrictJudge } from "./frame-pages";
import { openPopup, returnToSite } from "./popup";
import { hasCleanSnapshot } from "./secrets";

/** What the first sign-in leaves in the extension. */
const startAutoOpen = async (background: Worker): Promise<void> => {
  await background.evaluate(async () => {
    type Extension = {
      readonly chrome: { readonly storage: { local: { set: (items: object) => Promise<void> } } };
    };
    const { local } = (globalThis as unknown as Extension).chrome.storage;
    await local.set({ "auto-open": { "http://127.0.0.1/*": true } });
  });
};
const signInPage = (site: string): string => `${site}/cgi-bin/new-client?contest_id=${full.id}`;

const banner = (page: Page) => page.locator("better-judge-banner");

/** Waits until the frame has the sign-in form. The address must stay on the site of the judge. */
const expectApp = async (page: Page) => {
  const app = await openedApp(page);
  await expect(app.getByRole("button", { name: "Войти", exact: true })).toBeVisible();
  await expect(page).toHaveTitle(/Better Judge/u);
  await expect(app.getByRole("link", { name: "Вернуться на сайт" })).toHaveCount(0);
  await expect.poll(() => page.url()).toContain(`/cgi-bin/new-client#/contests/${full.id}`);
  return app;
};

const expectOriginal = async (page: Page): Promise<void> => {
  await expect(banner(page)).toBeVisible();
  await expect(page.locator("better-judge-app")).toHaveCount(0);
  await expect(page.locator("body")).toBeVisible();
};

const visit = async (context: BrowserContext, url: string): Promise<Page> => {
  const page = await context.newPage();
  await page.goto(url);
  return page;
};

const signInOnSite = async (page: Page, password: string): Promise<void> => {
  await page.locator('input[name="login"]').fill(alice.login);
  await fillPassword(page, password);
  await page.locator('input[type="submit"]').click();
};

test("a site opens by itself after the first sign-in, until the user switches that off", async ({
  background,
  context,
  judge,
}) => {
  const url = signInPage(judge);
  const page = await visit(context, url);
  await expectOriginal(page);
  // Opening the app is not enough: nobody may have signed in yet.
  await clickBanner(page);
  const app = await expectApp(page);
  await expectOriginal(await visit(context, url));
  await signIn(app, alice);
  await expect(app.getByRole("button", { name: `Выйти (${alice.login})` })).toBeVisible();
  await expect.poll(async () => await background.evaluate(isAccountIsolated, judge)).toBe(true);
  const second = await visit(context, url);
  const secondApp = await openedApp(second);
  await expect(secondApp.getByRole("button", { name: `Выйти (${alice.login})` })).toBeVisible();

  const popup = await openPopup(context, background, second);
  await expect.poll(popup.text).toContain("Открывать автоматически");
  await popup.toggle();
  await expectOriginal(await visit(context, url));
  // Signing out and signing in again does not switch automatic opening back on.
  await secondApp.getByRole("button", { name: `Выйти (${alice.login})` }).click();
  await signIn(secondApp, alice);
  await expect(secondApp.getByRole("button", { name: `Выйти (${alice.login})` })).toBeVisible();
  await expectOriginal(await visit(context, url));
});

test("a site with automatic opening turns into Better Judge and back in the same tab", async ({
  background,
  context,
  judge,
}) => {
  await startAutoOpen(background);
  const url = signInPage(judge);
  const page = await visit(context, url);
  await expectApp(page);
  await picture(page, "auto-open-login");
  await returnToSite(context, background, page);
  await expectOriginal(page);
  expect(page.url()).toBe(url);
  await page.reload();
  await expectOriginal(page);
  await expectNoSecrets(background, page);

  // The banner opens it again, and now a reload keeps it.
  await clickBanner(page);
  await expectApp(page);
  await page.reload();
  await expectApp(page);
  await expectApp(await visit(context, url));
  // The short address works in a new tab too, and the way back finds the contest.
  const short = await visit(context, page.url());
  await expectApp(short);
  await returnToSite(context, background, short);
  await expectOriginal(short);
  await expect(short).toHaveURL(url);
});

test("the popup returns to the current contest or the site root after a catalog reload", async ({
  background,
  context,
  judge,
}) => {
  await startAutoOpen(background);
  const page = await visit(context, signInPage(judge));
  await expectApp(page);
  await page.evaluate((id) => {
    globalThis.location.hash = `#/contests/${id}`;
  }, minimal.id);
  await returnToSite(context, background, page);
  await expectOriginal(page);
  await expect(page).toHaveURL(`${judge}/cgi-bin/new-client?contest_id=${minimal.id}`);

  const catalog = await visit(context, `${judge}/cgi-bin/new-client#/`);
  await openedApp(catalog);
  await catalog.reload();
  await openedApp(catalog);
  await returnToSite(context, background, catalog);
  // The mark of the return serves one load and leaves the address.
  await expect(catalog).toHaveURL(`${judge}/`);
  await expect(catalog.locator("better-judge-app")).toHaveCount(0);
});

test("the original page never shows before Better Judge", async ({
  background,
  context,
  judge,
}) => {
  await startAutoOpen(background);
  const page = await context.newPage();
  await page.addInitScript(() => {
    const seen: string[] = [];
    Object.assign(globalThis, { seen });
    const look = (): void => {
      const { body } = document;
      if (body instanceof HTMLElement) {
        seen.push(getComputedStyle(body).visibility);
      }
      requestAnimationFrame(look);
    };
    look();
  });
  await page.goto(signInPage(judge));
  await expectApp(page);
  const seen = await page.evaluate(() => (globalThis as unknown as { seen: string[] }).seen);
  expect(new Set(seen)).toEqual(new Set(["hidden"]));
});

test("the hidden judge cannot refresh away the active app", async ({
  background,
  context,
  judge,
}) => {
  await startAutoOpen(background);
  const page = await visit(context, signInPage(judge));
  const app = await expectApp(page);
  const isCancelled = await page.evaluate(async () => {
    const refresh = globalThis.document.createElement("meta");
    refresh.httpEquiv = "refresh";
    refresh.content = "0; url=/after-refresh";
    const attempt = new Promise<NavigateEvent>((resolve) => {
      globalThis.navigation.addEventListener("navigate", resolve, { once: true });
    });
    globalThis.document.head.append(refresh);
    const event = await attempt;
    return event.defaultPrevented;
  });
  expect(isCancelled).toBe(true);
  await expect(app.getByRole("button", { name: "Войти", exact: true })).toBeVisible();
  await returnToSite(context, background, page);
  await expectOriginal(page);
});

test("the history and a reload follow the screens of Better Judge", async ({
  background,
  context,
  judge,
}) => {
  await startAutoOpen(background);
  const page = await visit(context, `${judge}/`);
  await page.goto(signInPage(judge));
  const app = await expectApp(page);
  await signIn(app, alice);
  await expect(app.getByRole("button", { name: `Выйти (${alice.login})` })).toBeVisible();
  const { name, shortName } = problemA(full);
  await app.getByRole("button", { name: `${shortName} ${name}` }).click();
  const beforeSkip = page.url();
  const skip = app.getByRole("link", { name: "Перейти к содержимому" });
  await skip.focus();
  await skip.press("Enter");
  await expect(app.locator("#main-content")).toBeFocused();
  expect(page.url()).toBe(beforeSkip);
  await app.getByRole("link", { name: "Результаты" }).click();
  await expect(page).toHaveURL(/new-client#\/contests\/\d+\/standings$/u);
  await expect(app.getByRole("heading", { name: "Результаты" })).toBeVisible();
  await page.goBack();
  await expect(app.getByRole("heading", { name, exact: true })).toBeVisible();
  await page.goForward();
  await expect(app.getByRole("heading", { name: "Результаты" })).toBeVisible();
  await page.reload();
  const reloaded = await openedApp(page);
  await expect(reloaded.getByRole("button", { name: `Выйти (${alice.login})` })).toBeVisible();
  await expect(reloaded.getByRole("heading", { name: "Результаты" })).toBeVisible();
  // The logo leads to the list of contests.
  await reloaded.getByRole("link", { name: /better.judge/iu }).click();
  await expect(reloaded.getByRole("heading", { name: "Контесты" })).toBeVisible();
  await expect(page).toHaveURL(/new-client#\/$/u);
  await page.goBack();
  await expect(reloaded.getByRole("heading", { name: "Результаты" })).toBeVisible();
  await returnToSite(context, background, page);
  await expectOriginal(page);
  await expect(page).toHaveURL(signInPage(judge));
});

test("does not disturb a user who signs in on the site itself", async ({
  background,
  context,
  judge,
}) => {
  await startAutoOpen(background);
  const page = await visit(context, signInPage(judge));
  await expectApp(page);
  await returnToSite(context, background, page);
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
  // Falling back from a shared address is not an explicit choice to stay on the site.
  const page = await visit(context, `${judge}/cgi-bin/new-client#/contests/${full.id}`);
  await expectOriginal(page);
  await expect(page).toHaveURL(url);
  const popup = await openPopup(context, background, page);
  await expect.poll(popup.text).toContain("Открывать автоматически");
  await popup.toggle();
  const settings = await visit(context, `${extensionUrl}options.html`);
  const toggle = settings.getByRole("checkbox", {
    name: "Открывать автоматически контесты на http://127.0.0.1",
  });
  await expect(toggle).toBeChecked();
  await page.reload();
  await expectApp(page);
  await expectApp(await visit(context, url));
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expectOriginal(await visit(context, url));
});

test("a strict policy of the judge does not get in the way", async ({
  background: _ready,
  context,
  judge,
}) => {
  const { close, origin } = await startStrictJudge(judge);
  try {
    const page = await visit(context, signInPage(origin));
    await clickBanner(page);
    await expectApp(page);
  } finally {
    close();
  }
});

test("app.html does not work inside another site", async ({
  background,
  context,
  extensionUrl,
  judge,
}) => {
  const server = encodeURIComponent(`${judge}/cgi-bin/new-client`);
  const search = `?server=${server}&contest=${full.id}`;
  const { close, origin } = await startFramingSite(`${extensionUrl}app.html${search}`);
  try {
    const page = await visit(context, `${origin}/`);
    // The address in the manifest is dynamic, so the usual one leads nowhere.
    await expect.poll(() => page.frames()[1]?.url()).toBe("chrome-error://chromewebdata/");

    // Even with the right address the app refuses: it was opened for another port.
    await showAppInFrame(background, { search, url: `${origin}/` });
    const app = page.frameLocator("iframe");
    await expect(app.getByText("Better Judge здесь не открывается")).toBeVisible();
    await expect(app.locator("input, button, a")).toHaveCount(0);
  } finally {
    close();
  }
});

test("the secret check rejects incomplete readings and detects each source", () => {
  const token = "test-private-marker";
  const web = [{}, {}, "https://judge.example/new-client"];
  const clean = { extension: [{}, {}], top: web, frame: web };
  expect(hasCleanSnapshot(clean)).toBe(true);
  expect(hasCleanSnapshot({ ...clean, frame: undefined })).toBe(false);
  expect(hasCleanSnapshot({ ...clean, extension: "Error" })).toBe(false);
  for (const key of ["top", "frame", "extension"]) {
    const data = key === "extension" ? [{ SID: token }, {}] : [{ SID: token }, {}, web[2]];
    expect(hasCleanSnapshot({ ...clean, [key]: data })).toBe(false);
  }
  expect(hasCleanSnapshot({ ...clean, extension: [{ value: token }, {}] }, [token])).toBe(false);
  const accountKey = 'bj:account:["https://judge.example","/cgi-bin/new-client"]';
  const accountValue = JSON.stringify({
    instance: { origin: "https://judge.example", entryPath: "/cgi-bin/new-client" },
    user: { id: "1", login: "alice", displayName: "Alice" },
    pair: { SID: "0123456789abcdef", EJSID: "fedcba9876543210" },
  });
  expect(
    hasCleanSnapshot(
      {
        extension: [{ [`app:${accountKey}`]: accountValue }, {}],
        top: web,
        frame: [{ [accountKey]: accountValue }, {}, web[2]],
      },
      ["0123456789abcdef", "fedcba9876543210"],
    ),
  ).toBe(false);
  const encrypted = {
    iv: Array.from({ length: 12 }, () => 1),
    data: Array.from({ length: 32 }, () => 2),
  };
  const secondKey = accountKey.replace("/cgi-bin/", "/other/");
  expect(
    hasCleanSnapshot({
      ...clean,
      extension: [{ [`app:${accountKey}`]: encrypted, [`app:${secondKey}`]: encrypted }, {}],
    }),
  ).toBe(true);
  expect(
    hasCleanSnapshot({
      extension: [
        {
          [`app:${accountKey}`]: JSON.stringify({
            instance: { origin: "https://judge.example", entryPath: "/cgi-bin/new-client" },
            user: { id: "1", login: "alice", displayName: alice.password },
            pair: { SID: "0123456789abcdef", EJSID: "fedcba9876543210" },
          }),
        },
        {},
      ],
      top: web,
      frame: web,
    }),
  ).toBe(false);
});

test("signing out while another tab restores cancels its pending catalog", async ({
  background,
  context,
  judge,
}) => {
  const url = signInPage(judge);
  const page = await visit(context, url);
  await clickBanner(page);
  const app = await expectApp(page);
  await signIn(app, alice);
  const logout = app.getByRole("button", { name: `Выйти (${alice.login})` });
  await expect(logout).toBeVisible();
  await expect.poll(async () => await background.evaluate(isAccountIsolated, judge)).toBe(true);
  const second = await context.newPage();
  const gate = Promise.withResolvers<undefined>();
  let isWaiting = false;
  await second.route(`${judge}/cgi-bin/new-register**`, async (route) => {
    const params = new URLSearchParams(route.request().postData() ?? "");
    if (params.get("action") !== "user-contests-json") {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    isWaiting = true;
    await gate.promise;
    await route.fulfill({ response });
  });
  await second.goto(url, { waitUntil: "domcontentloaded" });
  const restoring = await openedApp(second);
  try {
    await expect.poll(() => isWaiting).toBe(true);
    await logout.click();
    await expect(restoring.getByRole("button", { name: "Войти", exact: true })).toBeVisible();
  } finally {
    gate.resolve(undefined);
  }
  await second.reload();
  await expect(
    (await openedApp(second)).getByRole("button", { name: "Войти", exact: true }),
  ).toBeVisible();
});
