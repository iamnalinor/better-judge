import { type ActivePage, parsePageReport } from "../domain/page-report.ts";

export type ActiveTabApi = {
  readonly scripting: {
    readonly executeScript: (injection: {
      files: string[];
      target: { tabId: number };
    }) => Promise<readonly (null | { readonly result?: unknown })[]>;
  };
  readonly tabs: {
    readonly query: (query: {
      active: boolean;
      currentWindow: boolean;
    }) => Promise<
      readonly { readonly id?: number | undefined; readonly status?: string | undefined }[]
    >;
  };
};

/** Looks for a contest in the active tab, which `activeTab` opens for the popup. */
export const findActivePage = async (api: ActiveTabApi): Promise<ActivePage> => {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) {
    return { kind: "system" };
  }
  try {
    const [injection] = await api.scripting.executeScript({
      files: ["/detect.js"],
      target: { tabId: tab.id },
    });
    // Firefox does not refuse a script on its own pages: it answers with `[null]`.
    return injection === undefined || injection === null
      ? { kind: "system" }
      : parsePageReport(injection.result);
  } catch {
    // Browser pages, extension stores and PDF files do not accept scripts. Chrome also gives no
    // access for a click made before the page has loaded, and only another click helps.
    return { kind: tab.status === "loading" ? "loading" : "system" };
  }
};
