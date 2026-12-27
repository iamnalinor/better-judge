import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";

import type { PageReport } from "../domain/page-report.ts";

import { appSearch } from "../domain/app-address.ts";
import { readJudgePage, readJuryPage } from "../page/judge-page.ts";
import { isReplaced, pageState } from "../page/document-state.ts";
import { tabMemory } from "../page/tab-memory.ts";

/** The popup runs this file in the active tab and gets its result. */
// eslint-disable-next-line import-x/no-default-export -- WXT reads the definition from the default export.
export default defineUnlistedScript((): PageReport => {
  const active = isReplaced();
  const contest = readJudgePage(document, location.href, tabMemory, active);
  if (contest !== undefined) {
    return {
      kind: "contest",
      isReplaced: active, token:pageState.token,
      name: contest.name,
      search: appSearch(contest.address),
    };
  }
  const url = readJuryPage(document, location.href);
  return url === undefined ? null : { kind: "jury", url };
});
