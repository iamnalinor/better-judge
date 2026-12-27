import { tabMemory } from "../page/tab-memory.ts";
import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";

import { readJudgePage } from "../page/judge-page.ts";
import { openApp } from "../page/judge-tab.ts";

/** The background runs this file in a tab where the user has asked for Better Judge. */
// eslint-disable-next-line import-x/no-default-export -- WXT reads the definition from the default export.
export default defineUnlistedScript(() => {
  const address = readJudgePage(document, location.href, tabMemory)?.address;
  if (address !== undefined) {
    openApp(address);
  }
});
