import { browser } from "@wxt-dev/browser";

import type { Credentials } from "@better-judge/contract";

import { BANNER_TAG } from "../background/open-tabs.ts";
import { appSearch } from "../domain/app-address.ts";
import { isRoute, routeContestId } from "../domain/app-route.ts";
import { BANNERS_KEY, readHiddenBanners } from "../domain/hidden-banners.ts";
import { hostPattern, type JudgeAddress } from "../domain/judge-address.ts";
import { isRecord, isReturnMessage, isTakeLoginMessage } from "../domain/messages.ts";
import { originalPageUrl } from "../domain/original-page.ts";
import { createOnce } from "../storage/once.ts";
import { showBanner } from "./banner.ts";
import { hasJudgeMarkup, readJudgePage } from "./judge-page.ts";
import { APP_TAG, coverPage, type PageCover } from "./page-cover.ts";
import { replacePage } from "./replace-page.ts";
import { readSignInForm } from "./sign-in-form.ts";
import { tabMemory } from "./tab-memory.ts";

export const isReplaced = (): boolean => document.querySelector(APP_TAG) !== null;

const tab: {
  takeLogin?: (() => Credentials | undefined) | undefined;
  active?: PageCover | undefined;
  leave?: (() => void) | undefined;
  revision: number;
} = { revision: 0 };
const lifetime = new AbortController();
export const beginOpening = (): PageCover => {
  tab.active?.restore();
  tab.active = coverPage();
  return tab.active;
};
const changed = (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>): void => {
  const change = changes[BANNERS_KEY];
  if (change === undefined) {
    return;
  }
  const pattern = hostPattern(location);
  const hasPattern = (items: unknown): boolean => Array.isArray(items) && items.includes(pattern);
  if (hasPattern(change.oldValue) === hasPattern(change.newValue)) {
    return;
  }
  tab.revision += 1;
  document.querySelector(BANNER_TAG)?.remove();
  const address = readJudgePage(document, location.href, tabMemory)?.address;
  if (address !== undefined && !hasPattern(change.newValue) && !isReplaced()) {
    void offerApp(address);
  }
};
export const watchBanner = (): void => {
  browser.storage.local.onChanged.addListener(changed);
  lifetime.signal.addEventListener(
    "abort",
    () => {
      browser.storage.local.onChanged.removeListener(changed);
      browser.runtime.onMessage.removeListener(handleTabMessage);
      Reflect.deleteProperty(globalThis, "betterJudgePage");
    },
    { once: true },
  );
};

export const offerApp = async (address: JudgeAddress): Promise<void> => {
  const current = tab.revision;
  const hidden = await readHiddenBanners(browser);
  if (
    current === tab.revision &&
    !lifetime.signal.aborted &&
    !isReplaced() &&
    !hidden.includes(hostPattern(address.instance))
  ) {
    showBanner(document, tabMemory, () => {
      replaceWithApp(address, beginOpening(), readSignInForm(document));
    });
  }
};

const appPageUrl = (address: JudgeAddress): string => {
  const route = isRoute(location.hash) ? location.hash : "";
  return `${browser.runtime.getURL("/app.html")}${appSearch(address)}${route}`;
};

/**
The page under the app is no use when the user has moved to another contest, or when it came from an
address of the app and shows an error. Then the way back leads to the page of the current contest.
*/
export const createReturnUrl = ({ contestId, instance }: JudgeAddress) => {
  const isPageAlive = hasJudgeMarkup(document);
  return (): string | undefined => {
    const current = routeContestId(location.hash) ?? contestId;
    return isPageAlive && current === contestId
      ? undefined
      : originalPageUrl({ instance, ...(current !== undefined && { contestId: current }) });
  };
};

export const replaceWithApp = (
  address: JudgeAddress,
  cover = beginOpening(),
  filled?: Credentials,
): void => {
  tab.active = cover;
  tab.takeLogin = createOnce(filled);
  tab.leave = replacePage({
    cover,
    src: appPageUrl(address),
    getReturnUrl: createReturnUrl(address),
    onReturn: () => {
      tab.takeLogin = undefined;
      tab.leave = undefined;
      if (tab.active !== cover) {
        return;
      }

      tab.active = undefined;
      void offerApp(address);
    },
  });
};

const revoke = (): void => {
  lifetime.abort();
  const cover = tab.active;
  tab.active = undefined;
  cover?.restore();
  document.querySelector(BANNER_TAG)?.remove();
};

/** Re-read the actual document, even when the browser can pin a message to its documentId. */
const hasReplaced = (search: unknown): boolean => {
  const address = readJudgePage(document, location.href, tabMemory)?.address;
  if (address === undefined || appSearch(address) !== search || lifetime.signal.aborted) {
    return false;
  }
  if (!isReplaced()) {
    replaceWithApp(address, beginOpening(), readSignInForm(document));
  }
  return true;
};

export const handleTabMessage = (
  message: unknown,
  _sender: unknown,
  respond: (answer: boolean | Credentials | undefined) => void,
): void => {
  if (isTakeLoginMessage(message)) {
    respond(tab.takeLogin?.());
    return;
  }
  if (isReturnMessage(message)) {
    const restore = tab.leave;
    restore?.();
    respond(restore !== undefined);
    return;
  }
  if (!isRecord(message)) {
    return;
  }
  if (message["type"] === "revoke" && message["pattern"] === hostPattern(location)) {
    revoke();
    respond(true);
  } else if (message["type"] === "replace") {
    respond(hasReplaced(message["search"]));
  }
};
