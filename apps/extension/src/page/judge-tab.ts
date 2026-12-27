import { tabMemory } from "./tab-memory.ts";
import { browser } from "@wxt-dev/browser";

import { appSearch } from "../domain/app-address.ts";
import { isRoute, routeContestId } from "../domain/frame-messages.ts";
import { BANNERS_KEY, readHiddenBanners } from "../domain/hidden-banners.ts";
import { hostPattern, type JudgeAddress } from "../domain/judge-address.ts";
import { isRecord, isReturnMessage } from "../domain/messages.ts";
import { originalPageUrl } from "../domain/original-page.ts";
import { showBanner } from "./banner.ts";
import { hasJudgeMarkup, readJudgePage } from "./judge-page.ts";
import { replacePage } from "./replace-page.ts";

import { APP_TAG, coverPage, type PageCover } from "./page-cover.ts";

import { BANNER_TAG } from "../background/open-tabs.ts";

let active: PageCover | undefined;
let leave: (() => void) | undefined;

export const isReplaced = (): boolean => document.querySelector(APP_TAG) !== null;

let revision = 0;
const lifetime = new AbortController();
export const beginOpening = (): PageCover => {
  active?.restore();
  active = coverPage();
  return active;
};
export const watchBanner = (): void => {
  const changed = (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>): void => {
    const change = changes[BANNERS_KEY];
    if (change === undefined) {
      return;
    }
    const pattern = hostPattern({ origin: location.origin, entryPath: "" });
    const hasPattern = (items: unknown): boolean => Array.isArray(items) && items.includes(pattern);
    if (hasPattern(change.oldValue) === hasPattern(change.newValue)) {
      return;
    }
    revision += 1;
    document.querySelector(BANNER_TAG)?.remove();
    const address = readJudgePage(document, location.href, tabMemory)?.address;
    if (!hasPattern(change.newValue) && address !== undefined && !isReplaced()) {
      void offerApp(address);
    }
  };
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
  const current = revision;
  const hidden = await readHiddenBanners(browser);
  if (
    !lifetime.signal.aborted &&
    current === revision &&
    !isReplaced() &&
    !hidden.includes(hostPattern(address.instance))
  ) {
    showBanner(document, tabMemory, () => {
      replaceWithApp(address);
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
const createReturnUrl = ({ contestId, instance }: JudgeAddress) => {
  const isPageAlive = hasJudgeMarkup(document);
  return (): string | undefined => {
    const current = routeContestId(location.hash) ?? contestId;
    return current === undefined || (isPageAlive && current === contestId)
      ? undefined
      : originalPageUrl({ instance, contestId: current });
  };
};

export const replaceWithApp = (address: JudgeAddress, cover = beginOpening()): void => {
  active = cover;
  leave = replacePage({
    cover,
    src: appPageUrl(address),
    getReturnUrl: createReturnUrl(address),
    onReturn: () => {
      leave = undefined;
      if (active === cover) {
        active = undefined;
        void offerApp(address);
      }
    },
  });
};

/** Re-read the actual document, even when the browser can pin a message to its documentId. */
export const handleTabMessage = (
  message: unknown,
  _sender: unknown,
  respond: (ok: boolean) => void,
): void => {
  if (isReturnMessage(message)) {
    const restore = leave;
    restore?.();
    respond(restore !== undefined);
    return;
  }
  if (!isRecord(message)) {
    return;
  }
  if (
    message["type"] === "revoke" &&
    message["pattern"] === hostPattern({ origin: location.origin, entryPath: "" })
  ) {
    lifetime.abort();
    const cover = active;
    active = undefined;
    cover?.restore();
    document.querySelector(BANNER_TAG)?.remove();
    respond(true);
    return;
  }
  if (message["type"] === "replace") {
    const address = readJudgePage(document, location.href, tabMemory)?.address;
    if (address === undefined || appSearch(address) !== message["search"]) {
      respond(false);
      return;
    }
    if (!isReplaced()) {
      replaceWithApp(address);
    }
    respond(true);
  }
};
