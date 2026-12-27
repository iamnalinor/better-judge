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

export const detectContest = async (
  api: Pick<ActiveTabApi, "scripting">,
  tabId: number,
): Promise<JudgeAddress | undefined> => {
  const [injection] = await api.scripting.executeScript({
    files: ["/detect.js"],
    target: { tabId },
  });
  if (injection?.error !== undefined) {
    throw injection.error instanceof Error ? injection.error : new Error(String(injection.error));
  }
  const search = injection?.result;
  const parsed = typeof search === "string" ? parseAppAddress(search) : undefined;
  return parsed?.kind === "ok" ? parsed.address : undefined;
};

export type ActiveContest = Intent & { readonly originalPath: string };

/** Looks for a contest in the active tab, which `activeTab` opens for the popup. */
export const findActiveContest = async (api: ActiveTabApi): Promise<ActiveContest | undefined> => {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) {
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
