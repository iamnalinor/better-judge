import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";

import { appSearch } from "../domain/app-address.ts";
import { readJudgePage } from "../page/judge-page.ts";

/** The popup runs this file in the active tab. Its result is the query of `app.html`. */
// eslint-disable-next-line import-x/no-default-export -- WXT reads the definition from the default export.
export default defineUnlistedScript(() => {
  const address = readJudgePage(document, location.href, sessionStorage);
  return address === undefined ? null : appSearch(address);
});
