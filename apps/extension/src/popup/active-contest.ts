import type { JudgeAddress } from "../domain/judge-address.ts";

import { parseAppAddress } from "../domain/app-address.ts";

export type ActiveTabApi = {
  readonly scripting: {
    readonly executeScript: (injection: {
      files: string[];
      target: { tabId: number };
    }) => Promise<readonly { readonly result?: unknown }[]>;
  };
  readonly tabs: {
    readonly query: (query: {
      active: boolean;
      currentWindow: boolean;
    }) => Promise<readonly { readonly id?: number | undefined }[]>;
  };
};

/** Looks for a contest in the active tab, which `activeTab` opens for the popup. */
export const findActiveContest = async (api: ActiveTabApi): Promise<JudgeAddress | undefined> => {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) {
    return undefined;
  }
  let search: unknown;
  try {
    const [injection] = await api.scripting.executeScript({
      files: ["/detect.js"],
      target: { tabId: tab.id },
    });
    search = injection?.result;
  } catch {
    // Browser pages, extension stores and PDF files do not accept scripts.
    return undefined;
  }
  const parsed = typeof search === "string" ? parseAppAddress(search) : undefined;
  return parsed?.kind === "ok" ? parsed.address : undefined;
};
