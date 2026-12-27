import { browser } from "@wxt-dev/browser";

import type { Credentials } from "@better-judge/contract";

import { BANNER_TAG } from "../background/open-tabs.ts";
import { appSearch } from "../domain/app-address.ts";
import { publicRoute, routeContestId } from "../domain/app-route.ts";
import { BANNERS_KEY, readHiddenBanners } from "../domain/hidden-banners.ts";
import { hostPattern, type JudgeAddress } from "../domain/judge-address.ts";
import { isRecord, isTakeLoginMessage } from "../domain/messages.ts";
import { reportFailure } from "../domain/diagnostic.ts";
import { hasStayed } from "./view.ts";
import { originalPageUrl, RECOVER_HASH, sitePageUrl } from "../domain/original-page.ts";
import { showBanner } from "./banner.ts";
import { hasJudgeMarkup, readJudgePage } from "./judge-page.ts";
import { createHandover } from "./login-handover.ts";
import { isReplaced, pageState } from "./document-state.ts";
import { coverPage, type PageCover } from "./page-cover.ts";
import { replacePage } from "./replace-page.ts";
import { readSignInForm } from "./sign-in-form.ts";
import { tabMemory } from "./tab-memory.ts";



const tab: {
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
  const address = readJudgePage(document, location.href, tabMemory, isReplaced())?.address;
  if (address !== undefined && !hasPattern(change.newValue) && !isReplaced()) {
    void offerApp(address);
  }
};
const resume = async (): Promise<void> => {
  tab.revision += 1;
  document.querySelector(BANNER_TAG)?.remove();
  try {
    if ((await browser.runtime.sendMessage("check-page-access")) !== true) {
      revoke();
      return;
    }
    if (hasStayed(tabMemory) && isReplaced()) {
      tab.active?.restore();
      return;
    }
    const page = readJudgePage(document, location.href, tabMemory);
    if (!isReplaced() && page !== undefined && hasJudgeMarkup(document)) {
      await offerApp(page.address);
    }
  } catch (error) {
    revoke();
    reportFailure("check-page-access", error);
  }
};

export const watchBanner = (): void => {
  globalThis.addEventListener("pageshow", ({ persisted }) => {
    if (persisted) {
      void resume();
    }
  }, {signal:lifetime.signal});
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
  let hidden: readonly string[];
  try {
    hidden = await readHiddenBanners(browser);
  } catch (error) {
    reportFailure("storage.local.get(hidden-banners)",error);
    return;
  }
  if (
    current === tab.revision &&
    !lifetime.signal.aborted &&
    !isReplaced() &&
    !hidden.includes(hostPattern(address.instance))
  ) {
    showBanner(document, tabMemory, () => {
      openWithForm(address);
    });
  }
};

const appPageUrl = (address: JudgeAddress): string => {
  const id = routeContestId(location.hash);
  const route = id === address.contestId ? publicRoute(location.hash) ?? "" : "";
  return `${browser.runtime.getURL("/app.html")}${appSearch(address)}${route}`;
};

/**
The page under the app is no use when the user has moved to another contest, or when it came from an
address of the app and shows an error. Then the way back leads to the page of the current contest.
*/
export const createReturnUrl = ({ contestId, instance }: JudgeAddress) => {
  return (explicit = true): string | undefined => {
    const current = routeContestId(location.hash) ?? contestId;
    const site = readJudgePage(document, location.href, tabMemory);
    if (hasJudgeMarkup(document) && site !== undefined && current === site.address.contestId) {
      return undefined;
    }
    const address = { instance, ...(current !== undefined && { contestId: current }) };
    return explicit ? originalPageUrl(address) : sitePageUrl(address) + RECOVER_HASH;
  };
};

const openWithForm = (address: JudgeAddress): void => {
  const filled = readSignInForm(document);
  replaceWithApp(address, beginOpening(), filled);
};

export const replaceWithApp = (
  address: JudgeAddress,
  cover: PageCover,
  filled?: Credentials,
): void => {
  tab.active = cover;
  const hasLogin = filled !== undefined;
  const handover = createHandover(appSearch(address), filled);
  const onLogin = (
    message: unknown,
    _sender: unknown,
    respond: (value?: Credentials) => void,
  ): void => {
    if (isTakeLoginMessage(message)) {
      respond(handover.answer(message));
    }
  };
  if (hasLogin) {
    browser.runtime.onMessage.addListener(onLogin);
  }
  const discard = (): void => {
    handover.discard();
    if (hasLogin) {
      browser.runtime.onMessage.removeListener(onLogin);
    }
  };
  cover.signal.addEventListener("abort", discard, { once: true });
  tab.leave = replacePage({
    cover, lifetime:lifetime.signal,
    onIdentify: handover.identify,
    onReady: discard,
    src: appPageUrl(address),
    getReturnUrl: createReturnUrl(address),
    onReturn: () => {
      tab.leave = undefined;
      if (tab.active !== cover) {
        return;
      }

      tab.active = undefined;
      const site = readJudgePage(document,location.href,tabMemory);
      if (site !== undefined && hasJudgeMarkup(document)) {
        void offerApp(site.address);
      }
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
const applyCommand = (search: unknown, shouldReturn: boolean): boolean => {
  const address = readJudgePage(document, location.href, tabMemory, isReplaced())?.address;
  if (address === undefined || appSearch(address) !== search || lifetime.signal.aborted) {
    return false;
  }
  if (shouldReturn) {
    if (!isReplaced() || tab.leave === undefined) {
      return false;
    }
    tab.leave();
  } else if (!isReplaced()) {
    openWithForm(address);
  }
  return true;
};

const delivered = new Set<string>();
const acceptCommand = (message: Readonly<Record<string,unknown>>): boolean => {
  const {requestId,expiresAt,token,search,type} = message;
  if (token !== pageState.token) {
    return false;
  }
  if (typeof requestId !== "string") {
    return applyCommand(search,type === "return-to-site");
  }
  if (typeof expiresAt !== "number" || expiresAt <= Date.now()) {
    return false;
  }
  if (!delivered.has(requestId) && !applyCommand(search,false)) {
    return false;
  }
  delivered.add(requestId);
  return true;
};

export const handleTabMessage = (
  message: unknown,
  _sender: unknown,
  respond: (isDone: boolean) => void,
): void => {
  if (!isRecord(message)) {
    return;
  }
  if (message["type"] === "revoke" && message["pattern"] === hostPattern(location)) {
    revoke();
    respond(true);
  } else if (message["type"] === "replace" || message["type"] === "return-to-site") {
    respond(acceptCommand(message));
  }
};
