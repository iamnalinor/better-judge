import { expect } from "@playwright/test";
import { z } from "zod";

import { full } from "../../live/participant";
import { appUrl, enterProblem, type Firefox, openedApp, test, uploadSolution } from "./browser";
import { answerPrompt, answerReturn, clickBrowser, clickPopup } from "./controls";
import { hasLogin, savePassword, waitForAutofill } from "./password-manager";
import { signInWithSavedLogin } from "./session";
import { control, editorContains, guard, hasPrompt } from "./unsaved";

const WIDGET = "better-judge_iamnalinor_github_io";
const handles = async (firefox: Firefox): Promise<string[]> => {
  const reply = await firefox.command("WebDriver:GetWindowHandles");
  const list = z.array(z.string());
  return Array.isArray(reply) ? list.parse(reply) : z.object({ value: list }).parse(reply).value;
};

const switchTab = async (firefox: Firefox, handle: string): Promise<void> => {
  await firefox.command("WebDriver:SwitchToWindow", { handle });
};

const waitForJudge = async (firefox: Firefox, url: string): Promise<void> => {
  await expect
    .poll(
      async () =>
        await firefox.runInChrome(
          `const page = document.querySelector("#judge-tab").linkedBrowser;
     if (page.currentURI.spec === args[0] && !page.webProgress.isLoadingDocument) return "ready";
     return page.currentURI.spec.split(/[?#]/)[0];`,
          url,
        ),
      { timeout: 15_000 },
    )
    .toBe("ready");
};

/** The first tab keeps an extension page: from there the test can see the popup and the scripts. */
const openPopup = async (
  firefox: Firefox,
  extensionUrl: string,
  {
    judge,
    suffix = `?contest_id=${full.id}`,
    autofill = false,
  }: { judge: string; suffix?: string; autofill?: boolean },
) => {
  await firefox.open(appUrl(extensionUrl, judge));
  const [helper] = z.tuple([z.string()]).parse(await handles(firefox));
  const url = `${judge}/cgi-bin/new-client${suffix}`;
  await firefox.runInChrome(
    `CustomizableUI.addWidgetToArea(args[0] + "-browser-action", "nav-bar");
     gBrowser.addTrustedTab(args[1]).id = "judge-tab";`,
    WIDGET,
    url,
  );
  await waitForJudge(firefox, url);
  const target = z.string().parse((await handles(firefox)).find((handle) => handle !== helper));
  if (autofill) {
    await switchTab(firefox, target);
    await waitForAutofill(firefox);
    await switchTab(firefox, helper);
  }
  await clickBrowser(firefox, "#judge-tab");
  await expect
    .poll(async () => await firefox.runInChrome('return gBrowser.selectedTab.id === "judge-tab";'))
    .toBe(true);
  await clickBrowser(firefox, `#${WIDGET}-BAP`);
  return { helper, target };
};

const popupText = async (firefox: Firefox) =>
  await firefox.run(
    "return browser.extension.getViews({ type: 'popup' })[0]?.document.body.innerText ?? '';",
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
    await clickPopup(firefox, "Разрешить и открыть");

    const button = answer === "allow" ? "primary" : "secondary";
    await answerPrompt(firefox, button);
    await expect
      .poll(
        async () =>
          await firefox.run(
            "return await browser.permissions.contains({ origins: ['http://localhost/*'] });",
          ),
      )
      .toBe(answer === "allow");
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
      await clickPopup(firefox, "Попробовать снова");
      await answerPrompt(firefox, "primary");
      await expect.poll(async () => await framesOfJudgeTab(firefox)).toEqual(["/app.html"]);
    }
    await firefox.run("await browser.permissions.remove({ origins: ['http://localhost/*'] });");
    await expect.poll(async () => await bannerHosts(firefox)).not.toContain("localhost");
    await expect.poll(async () => await framesOfJudgeTab(firefox)).toEqual([]);
    await expect.poll(firefox.text).toContain(`Нет доступа к ${new URL(local).host}`);
  });
}

const clickReturn = async (firefox: Firefox, helper: string) => {
  await firefox.leaveFrame();
  await switchTab(firefox, helper);
  await clickBrowser(firefox, "#judge-tab");
  await expect.poll(async () => await popupText(firefox)).toBe("");
  await clickBrowser(firefox, `#${WIDGET}-BAP`);
  await expect
    .poll(async () => await popupText(firefox))
    .toContain("Вернуться на оригинальный eJudge");
  // Marionette watches the helper tab. The native confirm belongs to the popup instead.
  await firefox.runInChrome(`
    window.returnPrompt = null;
    const owner = document.querySelector("browser.webextension-popup-browser").browsingContext;
    const observe = (dialog) => {
      Services.obs.removeObserver(observe, "common-dialog-loaded");
      window.returnPrompt = { dialog, fromPopup: dialog.args.owningBrowsingContext === owner };
    };
    Services.obs.addObserver(observe, "common-dialog-loaded");
  `);
  await clickPopup(firefox, "Вернуться на оригинальный eJudge");
};

test("granting access on a short address opens the app and the popup returns to eJudge", async ({
  extensionUrl,
  firefox,
  judge,
}) => {
  const site = judge.replace("127.0.0.1", "localhost");
  const { helper, target } = await openPopup(firefox, extensionUrl, {
    judge: site,
    suffix: `#/contests/${full.id}`,
  });
  await expect.poll(async () => await popupText(firefox)).toContain("Разрешить и открыть");
  await clickPopup(firefox, "Разрешить и открыть");
  await answerPrompt(firefox, "primary");
  await expect.poll(async () => await framesOfJudgeTab(firefox)).toEqual(["/app.html"]);
  await switchTab(firefox, target);
  await openedApp(firefox);
  await expect
    .poll(
      async () =>
        await firefox.run(
          `return document.querySelector('input[type="password"]') !== null && document.body.innerText.includes("Войти");`,
        ),
    )
    .toBe(true);
  await clickReturn(firefox, helper);
  await expect.poll(async () => await framesOfJudgeTab(firefox)).toEqual([]);
  expect(await firefox.runInChrome("return window.returnPrompt === null;")).toBe(true);
  expect(await hasPrompt(firefox)).toBe(false);
  await expect
    .poll(
      async () =>
        await firefox.runInChrome(
          'return document.querySelector("#judge-tab").linkedBrowser.currentURI.spec === args[0];',
          `${site}/cgi-bin/new-client?contest_id=${full.id}`,
        ),
    )
    .toBe(true);
});

test("granting access carries Firefox's saved login from the inspected document", async ({
  firefox,
  extensionUrl,
  observedJudge,
}) => {
  const site = observedJudge.origin.replace("127.0.0.1", "localhost");
  await savePassword(firefox, site);
  const { target } = await openPopup(firefox, extensionUrl, { judge: site, autofill: true });
  await clickPopup(firefox, "Разрешить и открыть");
  await answerPrompt(firefox, "primary");
  await switchTab(firefox, target);
  await openedApp(firefox);
  await expect.poll(async () => await hasLogin(firefox)).toBe(true);
  await signInWithSavedLogin(firefox, observedJudge.verifiedTokens);
});

for (const kind of ["draft", "tests"] as const) {
  test(`cancel and then confirm returning to the site after a refused ${kind} write`, async ({
    firefox,
    extensionUrl,
    judge,
  }) => {
    const { helper, target } = await openPopup(firefox, extensionUrl, { judge });
    await clickPopup(firefox, "Открыть в Better Judge");
    await expect.poll(async () => await framesOfJudgeTab(firefox)).toEqual(["/app.html"]);
    await switchTab(firefox, target);
    await openedApp(firefox);
    await enterProblem(firefox);
    await control(firefox, kind);
    const marker = await uploadSolution(firefox);
    if (kind === "tests") {
      await firefox.click('button[aria-label="Добавить тест"]');
      await firefox.type("[data-test-input]", "31 19");
    }
    await guard(firefox, true);
    const question = "Есть несохранённые изменения. Всё равно уйти?";
    await clickReturn(firefox, helper);
    await answerReturn(firefox, question, "cancel");
    await switchTab(firefox, target);
    await openedApp(firefox);
    await guard(firefox, true);
    await editorContains(firefox, marker);
    if (kind === "tests") {
      expect(
        await firefox.run('return document.querySelector("[data-test-input]").value === "31 19";'),
      ).toBe(true);
    }

    await clickReturn(firefox, helper);
    await answerReturn(firefox, question, "accept");
    await expect.poll(async () => await framesOfJudgeTab(firefox)).toEqual([]);
    await switchTab(firefox, target);
    await expect
      .poll(
        async () =>
          await firefox.run('return document.querySelector("input[name=login]") !== null;'),
      )
      .toBe(true);
  });
}
