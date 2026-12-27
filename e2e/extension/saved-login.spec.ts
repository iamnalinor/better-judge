import { type BrowserContext, expect, type Frame, type Page, type Worker } from "@playwright/test";
import { z } from "zod";

import { alice } from "../ejudge/stand-manifest";
import { action, full } from "../live/participant";
import { clickBanner, expectNoSecrets, openedApp, test } from "./browser";
import { openPopup, returnToSite } from "./popup";
import { observeSession } from "./secrets";

const signInPage = (judge: string): string => `${judge}/cgi-bin/new-client?contest_id=${full.id}`;
const OUR_FORM = ['input[name="username"]', 'input[type="password"]'] as const;
const SITE_FORM = ['input[name="login"]', 'input[name="password"]'] as const;

/** Compares inside the page: reports of a failure must not show the password. */
const hasLogin = async (
  page: Frame | Page,
  expected: { readonly login: string; readonly password: string },
): Promise<boolean> =>
  await page.evaluate(
    ([selectors, values]) => {
      const [login, password] = selectors.map((selector) =>
        globalThis.document.querySelector<HTMLInputElement>(selector),
      );
      return login?.value === values.login && password?.value === values.password;
    },
    [OUR_FORM, expected] as const,
  );
const EMPTY = { login: "", password: "" };

/** Playwright would put the values of `fill()` into the titles of the report. */
const fillSite = async (page: Page): Promise<void> => {
  await page.evaluate(
    ([[login, password], values]) => {
      const { document: site } = globalThis;
      site.querySelector<HTMLInputElement>(login)?.setRangeText(values.login);
      site.querySelector<HTMLInputElement>(password)?.setRangeText(values.password);
    },
    [SITE_FORM, alice] as const,
  );
};

const openForm = async (page: Page): Promise<Frame> => {
  const app = await openedApp(page);
  await expect(app.getByRole("button", { name: "Войти", exact: true })).toBeVisible();
  return app;
};

const checkSignIn = async (background: Worker, app: Frame): Promise<void> => {
  const { observe, verifiedTokens } = observeSession();
  app.page().on("request", (request) => {
    observe(request.postData() ?? "");
  });
  await expectNoSecrets(background, app);
  await app.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(app.getByRole("button", { name: `Выйти (${alice.login})` })).toBeVisible();
  await expectNoSecrets(background, app, await verifiedTokens());
};

const visit = async (context: BrowserContext, url: string): Promise<Page> => {
  const page = await context.newPage();
  await page.goto(url);
  return page;
};

test("the banner takes the filled login along, once, and does not sign in", async ({
  background,
  context,
  judge,
}) => {
  const page = await visit(context, signInPage(judge));
  const actions: (null | string)[] = [];
  page.on("request", (request) => {
    actions.push(action(request));
  });
  await fillSite(page);
  await clickBanner(page);
  const app = await openForm(page);
  expect(await hasLogin(app, alice)).toBe(true);
  await expect(app.getByRole("button", { name: "Войти", exact: true })).toBeEnabled();
  await expectNoSecrets(background, app);
  await expectNoSecrets(background, page);
  // The tab entry names this opening and holds nothing else of the site.
  expect(
    await page.evaluate(() => {
      const state = globalThis.history.state as null | Record<string, unknown>;
      return (
        state?.["app"] === "better-judge" &&
        typeof state["opening"] === "string" &&
        state["opening"] !== "" &&
        state["initial"] === true &&
        Object.keys(state).length === 3
      );
    }),
  ).toBe(true);

  // A reload of the frame alone asks again and gets nothing. The form comes back after a moment.
  await app.evaluate(() => {
    location.reload();
  });
  const reloaded = await openForm(page);
  await expect.poll(async () => await hasLogin(reloaded, EMPTY)).toBe(true);
  await page.reload();
  expect(await hasLogin(await openForm(page), EMPTY)).toBe(true);
  expect(actions.filter((name) => name?.includes("login") === true)).toEqual([]);

  // Back on the site the next press reads the form as it is now.
  await returnToSite(context, background, page);
  await expect(page.locator(SITE_FORM[1])).toBeVisible();
  await fillSite(page);
  await clickBanner(page);
  const other = await openForm(page);
  expect(await hasLogin(other, alice)).toBe(true);
  await checkSignIn(background, other);
});

test("an empty form of the site leaves ours empty", async ({
  background: _ready,
  context,
  judge,
}) => {
  const page = await visit(context, signInPage(judge));
  await clickBanner(page);
  const app = await openForm(page);
  expect(await hasLogin(app, EMPTY)).toBe(true);
  await expect(app.getByRole("button", { name: "Войти", exact: true })).toBeDisabled();
});

test("the popup takes the filled login along", async ({ background, context, judge }) => {
  const page = await visit(context, signInPage(judge));
  await fillSite(page);
  const popup = await openPopup(context, background, page);
  await expect.poll(popup.text).toContain("Открыть в Better Judge");
  await popup.click();
  const app = await openForm(page);
  expect(await hasLogin(app, alice)).toBe(true);
  await checkSignIn(background, app);
});

test("the page of the judge cannot read the login or send its own", async ({
  background: _ready,
  context,
  judge,
}) => {
  const page = await context.newPage();
  await page.addInitScript(() => {
    if (globalThis.parent !== globalThis.self) {
      return;
    }
    const heard: string[] = [];
    const fake = { login: "intruder", password: "intruder" };
    Object.assign(globalThis, { heard });
    globalThis.addEventListener(
      "message",
      ({ data, ports, source }) => {
        if (Object.is(source, globalThis)) {
          return;
        }
        heard.push(`${JSON.stringify(data)} ${ports.length}`);
        // The message gives the page the window of the frame, and both have one origin for it.
        for (const type of ["take-login", "better-judge:login", "better-judge:go"]) {
          const message = { ...fake, type, filled: fake, route: "#/login?login=intruder" };
          // eslint-disable-next-line sonarjs/post-message -- The page does not know the address of the frame.
          (source as null | Window)?.postMessage(message, "*");
          globalThis.postMessage(message, globalThis.location.origin);
        }
      },
      { capture: true },
    );
  });
  await page.goto(signInPage(judge));
  await clickBanner(page);
  const empty = await openForm(page);
  // The fakes have arrived by the time the frame has told the page its title.
  await expect(page).toHaveTitle(/Better Judge/u);
  expect(await hasLogin(empty, EMPTY)).toBe(true);

  await page.goto("about:blank");
  await page.goto(signInPage(judge));
  await fillSite(page);
  await clickBanner(page);
  const app = await openForm(page);
  await expect(page).toHaveTitle(/Better Judge/u);
  expect(await hasLogin(app, alice)).toBe(true);
  const seen = await page.evaluate((values) => {
    const { heard } = globalThis as unknown as { heard: string[] };
    const resources = globalThis.performance.getEntries().map(({ name }) => name);
    const markup = globalThis.document.documentElement.outerHTML;
    return {
      count: heard.length,
      isLeaked: [...heard, ...resources, markup, globalThis.location.href].some((text) =>
        text.includes(values),
      ),
      // The page has no way to talk to the extension itself.
      runtime: typeof (globalThis as { chrome?: { runtime?: unknown } }).chrome?.runtime,
    };
  }, alice.password);
  expect(seen).toEqual({ count: expect.any(Number), isLeaked: false, runtime: "undefined" });
  expect(seen.count).toBeGreaterThan(0);
});

/** Saves a password in the browser itself. */
const savePassword = async (context: BrowserContext, url: string): Promise<void> => {
  const page = await visit(context, "chrome://password-manager/passwords");
  await page.evaluate(
    async ([address, { login, password }]) => {
      type Settings = {
        readonly chrome: {
          readonly passwordsPrivate: { readonly addPassword: (entry: object) => Promise<void> };
        };
      };
      const { passwordsPrivate } = (globalThis as unknown as Settings).chrome;
      const entry = { url: address, username: login, password, note: "", useAccountStore: false };
      await passwordsPrivate.addPassword(entry);
    },
    [url, alice] as const,
  );
  await page.close();
};

/** Looks at the page without what Chrome takes for an action of the user, unlike Playwright. */
const createLook = async (context: BrowserContext, page: Page) => {
  const session = await context.newCDPSession(page);
  return async (expression: string): Promise<unknown> => {
    const options = { expression, returnByValue: true, userGesture: false };
    const { result } = await session.send("Runtime.evaluate", options);
    return result.value;
  };
};

const visitSaved = async (context: BrowserContext, judge: string) => {
  await savePassword(context, signInPage(judge));
  const page = await visit(context, signInPage(judge));
  const look = await createLook(context, page);
  const field = `document.querySelector('${SITE_FORM[1]}')`;
  await expect.poll(async () => await look(`${field}.matches(":autofill")`)).toBe(true);
  // Chrome shows the password but hides it from scripts until the first press.
  expect(await look(`${field}.value === ""`)).toBe(true);
  return { page, look };
};

test("a password saved in Chrome reaches the form", async ({ background, context, judge }) => {
  const { page, look } = await visitSaved(context, judge);
  const place = `(({ x, y, height }) => ({ x: x + 60, y: y + height / 2 }))(
    document.querySelector("better-judge-banner").getBoundingClientRect())`;
  const { x, y } = z.object({ x: z.number(), y: z.number() }).parse(await look(place));
  await page.mouse.click(x, y);
  const app = await openForm(page);
  expect(await hasLogin(app, alice)).toBe(true);
  await checkSignIn(background, app);
});

test("the popup copies exactly what Chrome exposes without a click on the judge", async ({
  context,
  background,
  judge,
}) => {
  const { page, look } = await visitSaved(context, judge);
  const popup = await openPopup(context, background, page);
  await expect.poll(popup.text).toContain("Открыть в Better Judge");
  await popup.click();
  const app = await openForm(page);
  // A toolbar click need not release a password in the document. Read only presence bits.
  const isExposed = async (selector: string) =>
    (await look(`document.querySelector('${selector}').value !== ""`)) === true;
  const login = (await isExposed(SITE_FORM[0])) ? alice.login : "";
  const password = (await isExposed(SITE_FORM[1])) ? alice.password : "";
  expect(await hasLogin(app, { login, password })).toBe(true);
  await expectNoSecrets(background, app);
});

test("the leak check sees secrets held only in the frame's replacement sessionStorage", async ({
  context,
  background,
  judge,
}) => {
  const page = await visit(context, signInPage(judge));
  await clickBanner(page);
  const app = await openForm(page);
  await expectNoSecrets(background, app);
  const marker = crypto.randomUUID();
  await app.evaluate((value) => {
    globalThis.sessionStorage.setItem("probe", value);
  }, marker);
  await expect(expectNoSecrets(background, app, [marker])).rejects.toThrow();
});
