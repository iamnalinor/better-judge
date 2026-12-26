import { browser } from "@wxt-dev/browser";

import { appSearch } from "../domain/app-address.ts";
import { isRoute } from "../domain/frame-messages.ts";
import { readHiddenBanners } from "../domain/hidden-banners.ts";
import { hostPattern, type JudgeAddress } from "../domain/judge-address.ts";
import { isReturnMessage } from "../domain/messages.ts";
import { showBanner } from "./banner.ts";
import { replacePage } from "./replace-page.ts";

/** Offers Better Judge on the original page, unless the user has switched the banner off here. */
export const offerApp = async (address: JudgeAddress): Promise<void> => {
  const hidden = await readHiddenBanners(browser);
  if (!hidden.includes(hostPattern(address.instance))) {
    showBanner(document, sessionStorage, () => {
      openApp(address);
    });
  }
};

const appPageUrl = (address: JudgeAddress): string => {
  const route = isRoute(location.hash) ? location.hash : "";
  return `${browser.runtime.getURL("/app.html")}${appSearch(address)}${route}`;
};

/**
Firefox does not trust any frame of a page that came over plain HTTP, and without that trust the app
cannot check the files that run solutions. There the app takes the whole tab under its own address.
*/
const isFrameLimited = import.meta.env["FIREFOX"] === true && !isSecureContext;

export const openApp = (address: JudgeAddress): void => {
  if (isFrameLimited) {
    // Replacing the entry keeps «Back» from leading to a page that opens the app again.
    location.replace(appPageUrl(address));
    return;
  }
  const leave = replacePage({
    src: appPageUrl(address),
    onReturn: () => {
      browser.runtime.onMessage.removeListener(onMessage);
      void offerApp(address);
    },
  });
  const onMessage = (message: unknown): void => {
    if (isReturnMessage(message)) {
      leave?.();
    }
  };
  if (leave !== undefined) {
    browser.runtime.onMessage.addListener(onMessage);
  }
};
