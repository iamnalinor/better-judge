import { expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";

import { full } from "../../live/participant";
import { appUrl, type Firefox, openedApp, test } from "./browser";
import { hasLogin, savePassword, waitForAutofill } from "./password-manager";
import { signInWithSavedLogin } from "./session";

const WIDGET = "better-judge_iamnalinor_github_io";
const POPUP = "browser.webextension-popup-browser";
const PROMPT = "#addon-webext-permissions-notification";
const PROMPT_DELAY = 1500;
const point = z.tuple([z.number(), z.number()]);

/**
Popups and permission prompts need the real mouse, so the test moves the one of the display. It clicks
the middle of the element, or `offsetY` below its top edge, or above its bottom edge if negative.
*/
const clickBrowser = async (firefox: Firefox, selector: string, offsetY = 0): Promise<void> => {
  const locate = async () =>
    await firefox.runInChrome(
      `const box = document.querySelector(args[0])?.getBoundingClientRect();
       return box && box.width > 0 && [
         Math.round((mozInnerScreenX + box.x + box.width / 2) * devicePixelRatio),
         Math.round((mozInnerScreenY
           + (args[1] === 0 ? box.y + box.height / 2 : (args[1] > 0 ? box.y : box.bottom) + args[1]))
           * devicePixelRatio)];`,
      selector,
      offsetY,
    );
  const position = async () => point.safeParse(await locate());
  await expect
    .poll(async () => {
      const { success } = await position();
      return success;
    })
    .toBe(true);
  // Firefox ignores early clicks on the permission prompt, and each of them prolongs the pause. Wait
  // before every click and retry only while the prompt is still visible.
  await expect(async () => {
    await delay(PROMPT_DELAY);
    const current = await position();
    if (!current.success && selector.startsWith(PROMPT)) {
      return;
    }
    const [x, y] = point.parse(current.data);
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- A tool of the developer's own system, see docs/extension.md.
    execFileSync("xdotool", ["mousemove", String(x), String(y), "sleep", "0.2", "click", "1"]);
    if (selector.startsWith(PROMPT)) {
      await expect
        .poll(
          async () => {
            const { success } = await position();
            return success;
          },
          { timeout: 3000 },
        )
        .toBe(false);
    }
  }).toPass({ timeout: 25_000 });
};

/** The first tab keeps an extension page: from there the test can see the popup and the scripts. */
const openPopup = async (
  firefox: Firefox,
  extensionUrl: string,
  { judge, suffix = `?contest_id=${full.id}` }: { judge: string; suffix?: string },
): Promise<void> => {
  await firefox.open(appUrl(extensionUrl, judge));
  await firefox.runInChrome(
    `CustomizableUI.addWidgetToArea(args[0] + "-browser-action", "nav-bar");
     const tab = gBrowser.addTrustedTab(args[1]);
     tab.id = "judge-tab";
     while (tab.linkedBrowser.currentURI.spec !== args[1] || tab.linkedBrowser.webProgress.isLoadingDocument) {
       await new Promise((resolve) => setTimeout(resolve, 100));
     }`,
    WIDGET,
    `${judge}/cgi-bin/new-client${suffix}`,
  );
  await clickBrowser(firefox, "#judge-tab");
  await clickBrowser(firefox, `#${WIDGET}-BAP`);
};

const popupText = async (firefox: Firefox) =>
  await firefox.run(
    "return browser.extension.getViews({ type: 'popup' })[0]?.document.body.innerText ?? '';",
  );
/** Distance from the top of the popup to the middle of its button. */
const popupButtonOffset = async (firefox: Firefox, text: string): Promise<number> =>
  z.number().parse(
    await firefox.run(
      `const { document } = browser.extension.getViews({ type: "popup" })[0];
       const box = [...document.querySelectorAll("button")].find((button) =>
         button.textContent.includes(args[0])).getBoundingClientRect();
       return box.y + box.height / 2;`,
      text,
    ),
  );
const framesOfJudgeTab = async (firefox: Firefox) =>
  await firefox.runInChrome(
    `const { children } = document.querySelector("#judge-tab").linkedBrowser.browsingContext;
     return children.map((frame) => frame.currentWindowGlobal.documentURI.filePath);`,
  );
const bannerHosts = async (firefox: Firefox) =>
  String(
    await firefox.run(
      "return (await browser.scripting.getRegisteredContentScripts()).flatMap((s) => s.matches).join(' ');",
    ),
  );

for (const answer of ["allow", "refuse"] as const) {
  test(`recognizes the contest by a click and lets the user ${answer} access`, async ({
    extensionUrl,
    firefox,
    judge,
  }) => {
    const local = judge.replace("127.0.0.1", "localhost");
    await openPopup(firefox, extensionUrl, { judge: local });
    await expect.poll(async () => await popupText(firefox)).toContain(full.name);
    expect(await popupText(firefox)).toContain(new URL(local).hostname);
    // The button is at the bottom of the popup.
    await clickBrowser(firefox, POPUP, -36);

    const button = answer === "allow" ? "primary" : "secondary";
    await clickBrowser(firefox, `${PROMPT} .popup-notification-${button}-button`);
    await expect
      .poll(async () => {
        const hosts = await bannerHosts(firefox);
        return hosts.includes("http://localhost/*");
      })
      .toBe(answer === "allow");
    await expect
      .poll(async () => await framesOfJudgeTab(firefox))
      .toEqual(answer === "allow" ? ["/app.html"] : []);
    expect(await firefox.runInChrome("return gBrowser.tabs.length;")).toBe(2);

    if (answer === "refuse") {
      if ((await popupText(firefox)) === "") {
        await clickBrowser(firefox, `#${WIDGET}-BAP`);
      }
      await expect.poll(async () => await popupText(firefox)).toContain("Доступ не выдан");
      expect(await popupText(firefox)).toContain("Попробовать снова");
      // Firefox keeps the height of the popup when its text gets shorter, so the button is above the bottom.
      await clickBrowser(firefox, POPUP, await popupButtonOffset(firefox, "Попробовать снова"));
      await clickBrowser(firefox, `${PROMPT} .popup-notification-primary-button`);
      await expect.poll(async () => await framesOfJudgeTab(firefox)).toEqual(["/app.html"]);
    }
    await firefox.run("await browser.permissions.remove({ origins: ['http://localhost/*'] });");
    await expect.poll(async () => await bannerHosts(firefox)).not.toContain("localhost");
    await expect.poll(async () => await framesOfJudgeTab(firefox)).toEqual([]);
    await expect.poll(firefox.text).toContain(`Нет доступа к ${new URL(local).host}`);
  });
}

test("granting access on a short address opens the app and the popup returns to eJudge", async ({
  extensionUrl,
  firefox,
  judge,
}) => {
  const site = judge.replace("127.0.0.1", "localhost");
  await openPopup(firefox, extensionUrl, { judge: site, suffix: `#/contests/${full.id}` });
  await expect.poll(async () => await popupText(firefox)).toContain("Разрешить и открыть");
  await clickBrowser(firefox, POPUP, -36);
  await clickBrowser(firefox, `${PROMPT} .popup-notification-primary-button`);
  await expect.poll(async () => await framesOfJudgeTab(firefox)).toEqual(["/app.html"]);
  await expect.poll(async () => await popupText(firefox)).toBe("");
  await clickBrowser(firefox, `#${WIDGET}-BAP`);
  await expect.poll(async () => await popupText(firefox)).toContain("Вернуться на сайт");
  await firefox.run(
    `const popup = browser.extension.getViews({ type: "popup" })[0];
     [...popup.document.querySelectorAll("button")].find((button) =>
       button.textContent.includes("Вернуться на сайт")).click();`,
  );
  await expect.poll(async () => await framesOfJudgeTab(firefox)).toEqual([]);
  await expect
    .poll(
      async () =>
        await firefox.runInChrome(
          'return document.querySelector("#judge-tab").linkedBrowser.currentURI.spec;',
        ),
    )
    .toBe(`${site}/cgi-bin/new-client?contest_id=${full.id}`);
});

test("granting access carries Firefox's saved login from the inspected document", async ({
  firefox,
  observedJudge,
}) => {
  const site = observedJudge.origin.replace("127.0.0.1", "localhost");
  await savePassword(firefox, site);
  await firefox.runInChrome(
    'CustomizableUI.addWidgetToArea(args[0] + "-browser-action", "nav-bar");',
    WIDGET,
  );
  await firefox.open(`${site}/cgi-bin/new-client?contest_id=${full.id}`);
  await waitForAutofill(firefox);
  await clickBrowser(firefox, `#${WIDGET}-BAP`);
  // Wait for the popup to finish measuring its text and button before clicking.
  await expect
    .poll(
      async () =>
        await firefox.runInChrome(
          'return document.querySelector("browser.webextension-popup-browser")?.getBoundingClientRect().height > 176;',
        ),
    )
    .toBe(true);
  await clickBrowser(firefox, POPUP, -36);
  await clickBrowser(firefox, `${PROMPT} .popup-notification-primary-button`);
  await openedApp(firefox);
  await expect.poll(async () => await hasLogin(firefox)).toBe(true);
  await signInWithSavedLogin(firefox, observedJudge.verifiedTokens);
});
