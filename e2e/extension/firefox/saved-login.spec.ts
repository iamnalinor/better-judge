import { expect } from "@playwright/test";

import { alice } from "../../ejudge/stand-manifest";
import { clickBanner, type Firefox, openedApp, openPlainHttp, signIn, test } from "./browser";

/** Saves a password in the browser itself, as its own prompt does. */
const savePassword = async (firefox: Firefox, origin: string): Promise<void> => {
  await firefox.runInChrome(
    `const login = Cc["@mozilla.org/login-manager/loginInfo;1"].createInstance(Ci.nsILoginInfo);
     login.init(args[0], args[0], null, args[1], args[2], "login", "password");
     await Services.logins.addLoginAsync(login);`,
    origin,
    alice.login,
    alice.password,
  );
};

/** Compares inside the page: reports of a failure must not show the password. */
const hasLogin = async (firefox: Firefox, { login, password } = alice): Promise<unknown> =>
  await firefox.run(
    `const [login, password] = ['input:not([type="password"])', 'input[type="password"]']
       .map((selector) => document.querySelector(selector)?.value);
     return login === args[0] && password === args[1];`,
    login,
    password,
  );

test("a password saved in Firefox reaches the form and signs in", async ({ firefox, judge }) => {
  await savePassword(firefox, judge);
  await clickBanner(firefox, judge, async () => {
    // Firefox fills the form a moment after the page has loaded.
    await expect
      .poll(
        async () =>
          await firefox.run("return document.querySelector('input[type=password]').value !== '';"),
      )
      .toBe(true);
  });
  await openedApp(firefox);
  await expect.poll(async () => await hasLogin(firefox)).toBe(true);
  await firefox.click("button", "Войти");
  await expect.poll(firefox.text).toContain("Результаты");
});

test("a page over plain HTTP gives nothing to the app in its own tab", async ({
  firefox,
  judge,
}) => {
  const site = await openPlainHttp(firefox, judge);
  await clickBanner(firefox, site, async () => {
    await firefox.type('input[name="login"]', alice.login);
    await firefox.type('input[name="password"]', alice.password);
  });
  await expect.poll(firefox.text).toContain(`Вход на ${new URL(site).host}`);
  expect(await hasLogin(firefox, { ...alice, login: "", password: "" })).toBe(true);
  // The form itself works there.
  await signIn(firefox);
  await expect.poll(firefox.text).toContain("Результаты");
});
