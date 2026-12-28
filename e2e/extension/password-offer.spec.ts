import { expect, type Worker } from "@playwright/test";

import { alice } from "../ejudge/stand-manifest";
import { full, signIn } from "../live/participant";
import { clickBanner, expectNoSecrets, openedApp, test } from "./browser";

/** Observe only completion and identity of native store calls in Chrome's isolated world. */
const offers = async (background: Worker, origin: string) =>
  await background.evaluate(async (address) => {
    type Chrome = {
      tabs: { query: (q: object) => Promise<{ id: number; url?: string }[]> };
      scripting: { executeScript: (q: object) => Promise<{ result?: unknown }[]> };
    };
    const { tabs, scripting } = (globalThis as unknown as { chrome: Chrome }).chrome;
    const open = await tabs.query({});
    const tab = open.find((item) => item.url?.startsWith(`${address}/cgi-bin/new-client`) === true);
    if (tab === undefined) {
      throw new Error("Missing judge tab");
    }
    const [probe] = await scripting.executeScript({
      target: { tabId: tab.id, frameIds: [0] },
      func: () => {
        const world = globalThis as {
          offers?: { login: string; origin: string; isUpdated: boolean }[];
        };
        if (world.offers === undefined) {
          world.offers = [];
          const native = navigator.credentials.store.bind(navigator.credentials);
          navigator.credentials.store = async (credential) => {
            await native(credential);
            const isUpdated =
              "password" in credential &&
              typeof credential.password === "string" &&
              credential.password.endsWith("-updated");
            world.offers?.push({ login: credential.id, origin: location.origin, isUpdated });
          };
        }
        return world.offers;
      },
    });
    return probe?.result;
  }, origin);

test("Chrome offers a password only after explicit sign-in and offers its update after logout", async ({
  background,
  context,
  judge,
}) => {
  const page = await context.newPage();
  await page.goto(`${judge}/cgi-bin/new-client?contest_id=${full.id}`);
  await page.evaluate(() => {
    const state = globalThis as { sawCredential?: boolean };
    globalThis.addEventListener("message", ({ data }) => {
      if (JSON.stringify([data]).includes("password")) {
        state.sawCredential = true;
      }
    });
    globalThis.navigator.credentials.store = async () => {
      await Promise.resolve();
      state.sawCredential = true;
    };
  });
  await clickBanner(page);
  const app = await openedApp(page);
  const logout = app.getByRole("button", { name: `Выйти (${alice.login})` });
  expect(await offers(background, judge)).toEqual([]);
  await signIn(app, alice, "deliberately-wrong");
  await expect(app.getByText("Сервер не принял логин или пароль")).toBeVisible();
  expect(await offers(background, judge)).toEqual([]);
  await signIn(app, alice);
  await expect(logout).toBeVisible();
  const first = { login: alice.login, origin: judge, isUpdated: false };
  await expect.poll(async () => await offers(background, judge)).toEqual([first]);
  await logout.click();
  await expect(app.getByRole("button", { name: "Войти", exact: true })).toBeVisible();
  expect(await offers(background, judge)).toEqual([first]);
  // The disposable stand accepts the new password for this test without changing shared fixtures.
  const changed = `${alice.password}-updated`;
  await context.route(`${judge}/cgi-bin/new-register**`, async (route) => {
    const params = new URLSearchParams(route.request().postData() ?? "");
    if (params.get("password") === changed) {
      params.set("password", alice.password);
      await route.continue({ postData: params.toString() });
    } else {
      await route.continue();
    }
  });
  await signIn(app, alice, changed);
  await expect(logout).toBeVisible();
  await expect
    .poll(async () => await offers(background, judge))
    .toEqual([first, { ...first, isUpdated: true }]);
  expect(
    await page.evaluate(() => (globalThis as { sawCredential?: boolean }).sawCredential),
  ).toBeUndefined();
  await expectNoSecrets(background, app, [changed]);
});
