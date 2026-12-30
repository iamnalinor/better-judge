import { expect } from "@playwright/test";

import { full } from "../../live/participant";
import { isAccountIsolated } from "../account-isolation";
import { startFramingSite } from "../frame-pages";
import {
  appUrl,
  clickBanner,
  expectAlice,
  type Firefox,
  openedApp,
  openProblem,
  signIn,
  test,
} from "./browser";
import { runInExtension } from "./extension-page";

const signInPage = (judge: string): string => `${judge}/cgi-bin/new-client?contest_id=${full.id}`;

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

/** The first sign-in switches automatic opening on. */
const openAfterSignIn = async (firefox: Firefox, judge: string): Promise<void> => {
  await clickBanner(firefox, judge);
  await openedApp(firefox);
  await signIn(firefox);
  await expect.poll(firefox.text).toContain("Результаты");
  await firefox.leaveFrame();
  await firefox.open("about:blank");
  await firefox.open(signInPage(judge));
  await openedApp(firefox);
  await expectAlice(firefox);
};

test("after the first sign-in a site turns into Better Judge and back in the same tab", async ({
  firefox,
  judge,
}) => {
  const url = signInPage(judge);
  await openAfterSignIn(firefox, judge);
  expect(await address(firefox)).toContain(`/cgi-bin/new-client#/contests/${full.id}`);
  expect(
    await runInExtension(firefox, `return (${isAccountIsolated.toString()})(args[0]);`, judge),
  ).toBe(true);
  await firefox.open(`${url}#better-judge-return`);
  await expectOriginal(firefox, url);
  await firefox.command("WebDriver:Refresh");
  await expectOriginal(firefox, url);
});

test("the history and a reload follow the screens of Better Judge", async ({ firefox, judge }) => {
  await openAfterSignIn(firefox, judge);
  await openProblem(firefox);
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
  await expectAlice(firefox);
  await expect.poll(heading).toBe("Результаты");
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
