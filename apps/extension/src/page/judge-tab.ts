import { browser } from "@wxt-dev/browser";

import type { LoginHandover } from "../domain/filled-login.ts";
import type { JudgeAddress } from "../domain/judge-address.ts";

import { BANNER_TAG } from "../background/open-tabs.ts";
import { appSearch } from "../domain/app-address.ts";
import { publicRoute, routeContestId } from "../domain/app-route.ts";
import { isRecord, isTakeLoginMessage } from "../domain/messages.ts";
import { originalPageUrl, RECOVER_HASH, sitePageUrl } from "../domain/original-page.ts";
import { reportStartupError } from "../startup-error.ts";
import { showBanner } from "./banner.ts";
import { isReplaced, pageState } from "./document-state.ts";
import { hasJudgeMarkup, pageParticipant, readAppPage, readJudgePage } from "./judge-page.ts";
import { createHandover } from "./login-handover.ts";
import { coverPage, type PageCover } from "./page-cover.ts";
import { readPageSettings } from "./page-settings.ts";
import { hasOfferedPassword } from "./password-offer.ts";
import { replacePage } from "./replace-page.ts";
import { readSignInForm } from "./sign-in-form.ts";
import { tabMemory } from "./tab-memory.ts";
import { hasStayed } from "./view.ts";

const tab: {
  active?: PageCover | undefined;
  leave?: (() => void) | undefined;
  /** Lasts until access is revoked. The document can outlive that and get its access back. */
  lifetime: AbortController;
  revision: number;
} = { lifetime: new AbortController(), revision: 0 };
export const beginOpening = (): PageCover => {
  tab.active?.restore();
  tab.revision += 1;
  tab.active = coverPage();
  return tab.active;
};
const applyBannerSetting = (isHidden: boolean): void => {
  tab.revision += 1;
  document.querySelector(BANNER_TAG)?.remove();
  const address = (isReplaced() ? readAppPage : readJudgePage)(
    document,
    location.href,
    tabMemory,
  )?.address;
  if (address !== undefined && !isHidden && !isReplaced()) {
    void offerApp(address);
  }
};
const isCurrentLifetime = (lifetime: AbortController, revision?: number): boolean =>
  !lifetime.signal.aborted &&
  tab.lifetime === lifetime &&
  (revision === undefined || revision === tab.revision);

const restoreOrOffer = async (): Promise<void> => {
  if (hasStayed(tabMemory) && isReplaced()) {
    tab.active?.restore();
    return;
  }
  const page = readJudgePage(document, location.href, tabMemory);
  if (page !== undefined && !isReplaced() && hasJudgeMarkup(document)) {
    await offerApp(page.address);
  }
};

const hasPageAccess = async (lifetime: AbortController, revision?: number): Promise<boolean> => {
  try {
    if ((await browser.runtime.sendMessage("check-page-access")) === true) {
      return isCurrentLifetime(lifetime, revision);
    }
  } catch (error) {
    void reportStartupError("check-page-access", error);
  }
  if (isCurrentLifetime(lifetime)) {
    revoke();
  }
  return false;
};

const resume = async (): Promise<void> => {
  const { lifetime } = tab;
  const revision = (tab.revision += 1);
  document.querySelector(BANNER_TAG)?.remove();
  if (!(await hasPageAccess(lifetime, revision))) {
    return;
  }
  await restoreOrOffer();
};

export const watchBanner = (): void => {
  if (tab.lifetime.signal.aborted) {
    tab.lifetime = new AbortController();
  }
  globalThis.addEventListener(
    "pageshow",
    ({ persisted }) => {
      if (persisted) {
        void resume();
      }
    },
    { signal: tab.lifetime.signal },
  );
  tab.lifetime.signal.addEventListener(
    "abort",
    () => {
      browser.runtime.onMessage.removeListener(handleTabMessage);
      Reflect.deleteProperty(globalThis, "betterJudgePage");
    },
    { once: true },
  );
};

export const offerApp = async (address: JudgeAddress): Promise<void> => {
  const current = tab.revision;
  const settings = await readPageSettings();
  if (
    settings !== undefined &&
    current === tab.revision &&
    !tab.lifetime.signal.aborted &&
    !isReplaced() &&
    !settings.isBannerHidden
  ) {
    showBanner(document, tabMemory, () => {
      openWithForm(address);
    });
  }
};

/** The deadline exposed the site. Only offer manual opening on a confirmed participant page. */
export const offerAfterTimeout = async (cover: PageCover): Promise<void> => {
  if (tab.active !== cover || !hasJudgeMarkup(document)) {
    return;
  }
  const site = readJudgePage(document, location.href, tabMemory);
  if (site !== undefined) {
    await offerApp(site.address);
  }
};

const appPageUrl = (address: JudgeAddress): string => {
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

const openWithForm = (address: JudgeAddress): void => {
  const current = readJudgePage(document, location.href, tabMemory)?.address;
  if (current === undefined || appSearch(current) !== appSearch(address)) {
    return;
  }
  const isMatching =
    !location.hash.startsWith("#/") || routeContestId(location.hash) === address.contestId;
  const filled =
    isMatching && address.contestId !== undefined ? readSignInForm(document, address) : undefined;
  replaceWithApp(address, beginOpening(), filled);
};

const currentHandover = (filled?: LoginHandover): LoginHandover | undefined => {
  if (filled !== undefined) {
    return filled;
  }
  const participant = pageParticipant(document, new URL(location.href));
  return participant === undefined ? undefined : { participant };
};

export const replaceWithApp = (
  address: JudgeAddress,
  cover: PageCover,
  filled?: LoginHandover,
): void => {
  tab.active = cover;
  const handover = createHandover(appSearch(address), currentHandover(filled));
  const onLogin = (
    message: unknown,
    _sender: unknown,
    respond: (value?: LoginHandover | true) => void,
  ): void => {
    if (isTakeLoginMessage(message)) {
      respond(handover.answer(message));
    }
  };
  browser.runtime.onMessage.addListener(onLogin);
  const disconnect = (): void => {
    handover.discard();
    browser.runtime.onMessage.removeListener(onLogin);
  };
  cover.signal.addEventListener("abort", disconnect, { once: true });
  tab.leave = replacePage({
    cover,
    lifetime: tab.lifetime.signal,
    onIdentify: handover.identify,
    onReady: handover.discard,
    src: appPageUrl(address),
    extensionId: browser.runtime.id,
    getReturnUrl: createReturnUrl(address),
    onReturn: () => {
      tab.leave = undefined;
      if (tab.active !== cover) {
        return;
      }

      tab.active = undefined;
      const site = readJudgePage(document, location.href, tabMemory);
      if (site !== undefined && hasJudgeMarkup(document)) {
        void offerApp(site.address);
      }
    },
  });
};

const revoke = (): void => {
  tab.lifetime.abort();
  const cover = tab.active;
  tab.active = undefined;
  cover?.restore();
  document.querySelector(BANNER_TAG)?.remove();
};

/** Re-read the actual document, even when the browser can pin a message to its documentId. */
const hasAppliedCommand = (search: unknown, shouldReturn: boolean): boolean => {
  const address = (isReplaced() ? readAppPage : readJudgePage)(
    document,
    location.href,
    tabMemory,
  )?.address;
  if (address === undefined || appSearch(address) !== search || tab.lifetime.signal.aborted) {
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
const hasAcceptedCommand = (message: Readonly<Record<string, unknown>>): boolean => {
  const { requestId, expiresAt, token: documentToken, search, type } = message;
  if (
    documentToken !== pageState.token ||
    (type === "return-to-site" && message["writer"] !== pageState.writer)
  ) {
    return false;
  }
  if (typeof requestId !== "string") {
    return hasAppliedCommand(search, type === "return-to-site");
  }
  if (typeof expiresAt !== "number" || expiresAt <= Date.now()) {
    return false;
  }
  if (!delivered.has(requestId) && !hasAppliedCommand(search, false)) {
    return false;
  }
  delivered.add(requestId);
  return true;
};

export const handleTabMessage = (
  message: unknown,
  _sender: unknown,
  respond: (isDone: boolean) => void,
): true | undefined => {
  if (!isRecord(message)) {
    return undefined;
  }
  if (message["type"] === "offer-password" || message["type"] === "revoke") {
    const { lifetime } = tab;
    const check = async (): Promise<void> => {
      respond(
        message["type"] === "revoke"
          ? !(await hasPageAccess(lifetime))
          : await hasOfferedPassword(message),
      );
    };
    void check();
    return true;
  }
  if (message["type"] === "banner-setting" && typeof message["isHidden"] === "boolean") {
    applyBannerSetting(message["isHidden"]);
    respond(true);
    return undefined;
  }
  if (message["type"] === "replace" || message["type"] === "return-to-site") {
    respond(hasAcceptedCommand(message));
  }
  return undefined;
};
