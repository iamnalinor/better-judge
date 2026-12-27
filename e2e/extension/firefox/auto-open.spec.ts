import { expect } from "@playwright/test";

import { full } from "../../live/participant";
import { startFramingSite } from "../frame-pages";
import {
  appUrl,
  clickBanner,
  enterProblem,
  EXTENSION_ID,
  type Firefox,
  openedApp,
  signIn,
  test,
} from "./browser";

const nativePage = (judge: string): string =>
  `${judge.replace("127.0.0.1", () => "native.localhost")}/cgi-bin/new-client?contest_id=${full.id}`;

const address = async (firefox: Firefox): Promise<string> =>
  String(await firefox.runInChrome("return gBrowser.selectedBrowser.currentURI.spec;"));

const expectOriginal = async (firefox: Firefox, url: string): Promise<void> => {
  await firefox.leaveFrame();
  await expect
    .poll(
      async () =>
        await firefox.run(
          `return document.querySelector("better-judge-banner") !== null
             && document.querySelector("better-judge-app") === null
             && getComputedStyle(document.body).visibility;`,
        ),
    )
    .toBe("visible");
  expect(await address(firefox)).toBe(url);
};

const openNative = async (firefox: Firefox, url: string): Promise<void> => {
  // The first page can load before the extension has registered its script.
  await expect(async () => {
    await firefox.open(url);
    await openedApp(firefox, 2000);
  }).toPass();
};

test("a native site turns into Better Judge and back in the same tab", async ({
  firefox,
  judge,
}) => {
  const url = nativePage(judge);
  await openNative(firefox, url);
  await expect.poll(firefox.text).toContain("Вернуться на сайт");
  expect(await address(firefox)).toContain(`/cgi-bin/new-client#/contests/${full.id}`);
  await firefox.click('a[href*="#better-judge-return"]');
  await expectOriginal(firefox, url);
  await firefox.command("WebDriver:Refresh");
  await expectOriginal(firefox, url);
});

test("the history and a reload follow the screens of Better Judge", async ({ firefox, judge }) => {
  await openNative(firefox, nativePage(judge));
  await enterProblem(firefox);
  const heading = async () => await firefox.run("return document.querySelector('h1')?.innerText;");
  const problem = await heading();
  await firefox.click('a[href$="/standings"]');
  await expect.poll(heading).toBe("Результаты");
  await firefox.goBack();
  await expect.poll(heading).toBe(problem);
  await firefox.goForward();
  await expect.poll(heading).toBe("Результаты");
  await firefox.leaveFrame();
  await firefox.command("WebDriver:Refresh");
  await openedApp(firefox);
  await signIn(firefox);
  await expect.poll(heading).toBe("Результаты");
});

/** The name leads to the stand, but unlike `127.0.0.1` the browser does not trust it over HTTP. */
const openPlainHttp = async (firefox: Firefox, judge: string): Promise<string> => {
  await firefox.runInChrome(
    `Services.prefs.setCharPref("network.dns.localDomains", "judge.test");
     const { ExtensionPermissions } = ChromeUtils.importESModule(
       "resource://gre/modules/ExtensionPermissions.sys.mjs");
     const { extension } = WebExtensionPolicy.getByID(args[0]);
     await ExtensionPermissions.add(args[0],
       { origins: ["http://judge.test/*"], permissions: [] }, extension);`,
    EXTENSION_ID,
  );
  return judge.replace("127.0.0.1", () => "judge.test");
};

test("takes the whole tab where Firefox would limit a frame", async ({
  extensionUrl,
  firefox,
  judge,
}) => {
  const site = await openPlainHttp(firefox, judge);
  await clickBanner(firefox, site);
  await expect.poll(async () => await address(firefox)).toContain(`${extensionUrl}app.html`);
  await expect.poll(firefox.text).toContain(`Вход на ${new URL(site).host}`);
  await firefox.click('a[href*="#better-judge-return"]');
  await expectOriginal(firefox, `${site}/cgi-bin/new-client?contest_id=${full.id}`);
});

test("app.html does not work inside another site", async ({ extensionUrl, firefox, judge }) => {
  const { close, origin } = await startFramingSite(appUrl(extensionUrl, judge));
  try {
    // The extension may read the first site, but it was opened for another port. It has no access to
    // the second one at all.
    for (const site of [origin, origin.replace("127.0.0.1", () => "localhost")]) {
      await firefox.leaveFrame();
      await firefox.open(`${site}/`);
      await firefox.enterFrame();
      await expect.poll(firefox.text).toContain("Better Judge здесь не открывается");
      expect(await firefox.run("return document.querySelector('input, button, a');")).toBeNull();
    }
  } finally {
    close();
  }
});
