import { browser } from "@wxt-dev/browser";

import type { JudgeAddress } from "../domain/judge-address.ts";

import { appSearch } from "../domain/app-address.ts";
import { publicRoute, routeContestId } from "../domain/app-route.ts";
import { originalPageUrl, RECOVER_HASH, sitePageUrl } from "../domain/original-page.ts";
import { hasJudgeMarkup, readJudgePage } from "./judge-page.ts";
import { tabMemory } from "./tab-memory.ts";

export const appPageUrl = (address: JudgeAddress): string => {
  const id = routeContestId(location.hash);
  const route = id === address.contestId ? (publicRoute(location.hash) ?? "") : "";
  return `${browser.runtime.getURL("/app.html")}${appSearch(address)}${route}`;
};

/**
The page under the app is no use when the user has moved to another contest, or when it came from an
address of the app and shows an error. Then the way back leads to the page of the current contest.
*/
export const createReturnUrl = ({ contestId, instance }: JudgeAddress) => {
  return (isExplicit = true): string | undefined => {
    const current = routeContestId(location.hash) ?? contestId;
    const site = readJudgePage(document, location.href, tabMemory);
    if (site !== undefined && current === site.address.contestId && hasJudgeMarkup(document)) {
      return undefined;
    }
    const address = { instance, ...(current !== undefined && { contestId: current }) };
    return isExplicit ? originalPageUrl(address) : sitePageUrl(address) + RECOVER_HASH;
  };
};
