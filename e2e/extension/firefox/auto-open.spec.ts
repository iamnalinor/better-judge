import { expect } from "@playwright/test";

import { full } from "../../live/participant";
import { type Firefox, test } from "./browser";

const address = async (firefox: Firefox): Promise<string> =>
  String(await firefox.runInChrome("return gBrowser.selectedBrowser.currentURI.spec;"));

const hasBanner = async (firefox: Firefox): Promise<boolean> =>
  (await firefox.run("return document.querySelector('better-judge-banner') !== null;")) === true;

/** Goes there as from the address bar: WebDriver waits for a page that leaves before it loads. */
const visit = async (firefox: Firefox, url: string): Promise<void> => {
  await firefox.runInChrome(
    `gBrowser.selectedBrowser.fixupAndLoadURIString(args[0], {
       triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });`,
    url,
  );
};

const expectOriginal = async (firefox: Firefox, url: string): Promise<void> => {
  await expect.poll(async () => await hasBanner(firefox)).toBe(true);
  expect(await address(firefox)).toBe(url);
};

test("a native site opens by itself, and the original stays after a return", async ({
  firefox,
  judge,
}) => {
  const site = judge.replace("127.0.0.1", () => "native.localhost");
  const url = `${site}/cgi-bin/new-client?contest_id=${full.id}`;
  const expectApp = async (): Promise<void> => {
    await expect.poll(async () => await address(firefox)).toContain("/app.html");
    await expect.poll(firefox.text).toContain("Вернуться на сайт");
  };
  // The first page can load before the extension has registered its script.
  await expect(async () => {
    await visit(firefox, url);
    await expect.poll(async () => await address(firefox), { timeout: 2000 }).toContain("/app.html");
  }).toPass();
  await expectApp();

  await firefox.command("WebDriver:Back");
  await expectOriginal(firefox, url);
  await firefox.command("WebDriver:Refresh");
  await expectOriginal(firefox, url);

  await firefox.runInChrome(
    "gBrowser.selectedTab = gBrowser.addTrustedTab('about:blank'); await 0;",
  );
  const [, tab] = (await firefox.command("WebDriver:GetWindowHandles")) as string[];
  await firefox.command("WebDriver:SwitchToWindow", { handle: tab, focus: true });
  await visit(firefox, url);
  await expectApp();
  await firefox.click('a[href*="#better-judge-return"]');
  await expectOriginal(firefox, url);
  await firefox.command("WebDriver:Refresh");
  await expectOriginal(firefox, url);
});
