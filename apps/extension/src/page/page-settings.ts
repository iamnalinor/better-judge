import { browser } from "@wxt-dev/browser";

import { isLocale } from "@better-judge/app-shell";

import { backgroundReply } from "../background-reply.ts";
import { isRecord, type PageSettings } from "../domain/messages.ts";
import { reportStartupError } from "../startup-error.ts";

const parsePageSettings = (value: unknown): PageSettings | undefined =>
  isRecord(value) &&
  typeof value["isAutoOpen"] === "boolean" &&
  typeof value["isBannerHidden"] === "boolean"
    ? {
        locale: isLocale(value["locale"]) ? value["locale"] : "en",
        isAutoOpen: value["isAutoOpen"],
        isBannerHidden: value["isBannerHidden"],
      }
    : undefined;

/** Reads only the page-level flags from the background so storage.local stays off content scripts. */
export const readPageSettings = async (): Promise<PageSettings | undefined> => {
  try {
    const reply = backgroundReply(await browser.runtime.sendMessage("page-settings"));
    return parsePageSettings(reply);
  } catch (error) {
    void reportStartupError("page-settings", error);
    return undefined;
  }
};
