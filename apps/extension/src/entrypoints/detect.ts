import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";

import type { PageReport } from "../domain/page-report.ts";

import { appSearch } from "../domain/app-address.ts";
import { contestName, readJudgePage, readJuryPage } from "../page/judge-page.ts";
import { tabMemory } from "../page/tab-memory.ts";
import { APP_TAG } from "../page/replace-page.ts";

/** The popup runs this file in the active tab and gets its result. */
// eslint-disable-next-line import-x/no-default-export -- WXT reads the definition from the default export.
export default defineUnlistedScript((): PageReport => {
  const address = readJudgePage(document, location.href, tabMemory);
  if (address !== undefined) {
    return {
      kind: "contest",
      isReplaced: document.querySelector(APP_TAG) !== null,
      name: contestName(document.title),
      search: appSearch(address),
    };
  }
  const url = readJuryPage(document, location.href);
  return url === undefined ? null : { kind: "jury", url };
});
