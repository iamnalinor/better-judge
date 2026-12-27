import { expect } from "@playwright/test";

import type { Firefox } from "./browser";

import { alice } from "../../ejudge/stand-manifest";

/** Saves a password in the browser itself, as its own prompt does. */
export const savePassword = async (firefox: Firefox, origin: string): Promise<void> => {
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
export const hasLogin = async (firefox: Firefox, { login, password } = alice): Promise<unknown> =>
  await firefox.run(
    `const [login, password] = ['input:not([type="password"])', 'input[type="password"]']
       .map((selector) => document.querySelector(selector)?.value);
     return login === args[0] && password === args[1];`,
    login,
    password,
  );

export const waitForAutofill = async (firefox: Firefox): Promise<void> => {
  await expect
    .poll(
      async () =>
        await firefox.run("return document.querySelector('input[type=password]').value !== '';"),
    )
    .toBe(true);
};
