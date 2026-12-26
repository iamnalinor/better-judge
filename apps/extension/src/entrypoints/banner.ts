import { browser } from "@wxt-dev/browser";
import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";

import type { ExtensionMessage } from "../domain/messages.ts";

import { appSearch } from "../domain/app-address.ts";
import { hostPattern } from "../domain/judge-address.ts";
import { keepReturn } from "../page/auto-open.ts";
import { showBanner } from "../page/banner.ts";
import { readJudgePage } from "../page/judge-page.ts";
import { tabMemory } from "../page/tab-memory.ts";

// eslint-disable-next-line import-x/no-default-export -- WXT reads the definition from the default export.
export default defineUnlistedScript(() => {
  keepReturn(location, history, tabMemory);
  const address = readJudgePage(document, location.href, tabMemory);
  if (address === undefined) {
    return;
  }
  const banner = showBanner(document, tabMemory, () => {
    void browser.runtime.sendMessage({
      type: "open-app",
      search: appSearch(address),
    } satisfies ExtensionMessage);
  });
  if (banner === undefined) {
    return;
  }
  const remove = (message: unknown): void => {
    if (
      typeof message !== "object" ||
      message === null ||
      !("type" in message) ||
      message.type !== "remove-banner" ||
      !("origins" in message) ||
      !Array.isArray(message.origins) ||
      !message.origins.includes(hostPattern(address.instance))
    ) {
      return;
    }
    banner.remove();
  };
  browser.runtime.onMessage.addListener(remove);
  banner.signal.addEventListener(
    "abort",
    () => {
      browser.runtime.onMessage.removeListener(remove);
    },
    { once: true },
  );
});
