import { expect } from "@playwright/test";

import type { Firefox } from "./browser";

import { hasCleanSnapshot, readWebStorage } from "../secrets";
import { runInExtension } from "./extension-page";

/** Keep the app and its in-memory Web Storage alive while reading both extension areas. */
export const expectNoSecrets = async (firefox: Firefox, tokens: readonly string[] = []) => {
  const web = `return (${readWebStorage.toString()})(window.wrappedJSObject ?? window);`;
  const frame = await firefox.run(web);
  const extension = await runInExtension(
    firefox,
    "return [await browser.storage.local.get(null), await browser.storage.session.get(null)];",
  );
  const top = await firefox.run(web);
  expect(frame !== null && hasCleanSnapshot({ extension, top, frame }, tokens)).toBe(true);
  await firefox.enterFrame("better-judge-app");
};

export const signInWithSavedLogin = async (
  firefox: Firefox,
  verifiedTokens: () => Promise<readonly string[]>,
) => {
  await expectNoSecrets(firefox);
  await firefox.click("button", "Войти");
  await expect.poll(async () => (await firefox.text()).includes("Результаты")).toBe(true);
  await expectNoSecrets(firefox, await verifiedTokens());
};
