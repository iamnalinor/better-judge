import { browser } from "@wxt-dev/browser";
import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";

import type { ExtensionMessage } from "../domain/messages.ts";

import { appSearch } from "../domain/app-address.ts";
import { showBanner } from "../page/banner.ts";
import { readJudgePage } from "../page/judge-page.ts";

// eslint-disable-next-line import-x/no-default-export -- WXT reads the definition from the default export.
export default defineUnlistedScript(() => {
  const address = readJudgePage(document, location.href, sessionStorage);
  if (address === undefined) {
    return;
  }
  showBanner(document, sessionStorage, () => {
    void browser.runtime.sendMessage({
      type: "open-app",
      search: appSearch(address),
    } satisfies ExtensionMessage);
  });
});
