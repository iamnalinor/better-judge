import type { JudgeAddress } from "../domain/judge-address.ts";
import type { Intent } from "../storage/connection-intent.ts";

import { parseAppAddress } from "../domain/app-address.ts";

export type ActiveTabApi = {
  readonly scripting: {
    readonly executeScript: (injection: {
      files: string[];
      target: { tabId: number };
    }) => Promise<readonly (null | { readonly result?: unknown; readonly error?: unknown })[]>;
  };
  readonly tabs: {
    readonly query: (query: {
      active: boolean;
      currentWindow: boolean;
    }) => Promise<
      readonly { readonly id?: number | undefined; readonly url?: string | undefined }[]
    >;
  };
};

/** The error crosses from the page, so it can arrive as a plain object with a message. */
const injectionError = (error: unknown): Error => {
  if (error instanceof Error) {
    return error;
  }
  const reason =
    typeof error === "object" && error !== null && "message" in error ? error.message : error;
  return new Error(typeof reason === "string" ? reason : "Unknown error");
};

export const detectContest = async (
  api: Pick<ActiveTabApi, "scripting">,
  tabId: number,
): Promise<JudgeAddress | undefined> => {
  const [injection] = await api.scripting.executeScript({
    files: ["/detect.js"],
    target: { tabId },
  });
  if (injection?.error !== undefined) {
    throw injectionError(injection.error);
  }
  const search = injection?.result;
  const parsed = typeof search === "string" ? parseAppAddress(search) : undefined;
  return parsed?.kind === "ok" ? parsed.address : undefined;
};

export type ActiveContest = Intent & { readonly originalPath: string };

/** Browsers refuse scripts on their own pages: that is no contest, not a failure. */
const isWebPage = (url: string | undefined): boolean => url === undefined || /^https?:/u.test(url);

/** Looks for a contest in the active tab, which `activeTab` opens for the popup. */
export const findActiveContest = async (api: ActiveTabApi): Promise<ActiveContest | undefined> => {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined || !isWebPage(tab.url)) {
    return undefined;
  }
  const address = await detectContest(api, tab.id);
  if (address === undefined) {
    return undefined;
  }
  // The participant program also handles contests detected on the registration page.
  const source = URL.parse(tab.url ?? "");
  const { entryPath, origin } = address.instance;
  const registration = entryPath.replace(/\/new-client(\.cgi)?$/u, "/new-register$1");
  const originalPath =
    source?.origin === origin && source.pathname === registration ? registration : entryPath;
  return { address, tabId: tab.id, originalPath };
};
