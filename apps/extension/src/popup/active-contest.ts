import type { JudgeAddress } from "../domain/judge-address.ts";
import type { ActivePage } from "../domain/page-report.ts";

import { type DetectionApi, detectPage } from "../detect-page.ts";
import { diagnostic } from "../domain/diagnostic.ts";

export type ActiveTabApi = DetectionApi & {
  readonly tabs: {
    readonly query: (query: { active: boolean; currentWindow: boolean }) => Promise<
      readonly {
        readonly id?: number | undefined;
        readonly status?: string | undefined;
        readonly url?: string | undefined;
      }[]
    >;
  };
};

export type FoundPage = Extract<ActivePage, { kind: "contest" }> & {
  readonly originalPath: string;
};
export type PopupPage = Exclude<ActivePage, { kind: "contest" }> | FoundPage;

const isRestricted = (url: URL): boolean =>
  !["https:", "http:"].includes(url.protocol) ||
  ["chromewebstore.google.com", "addons.mozilla.org", "microsoftedge.microsoft.com"].includes(
    url.hostname,
  ) ||
  (url.hostname === "chrome.google.com" && url.pathname.startsWith("/webstore")) ||
  /\.pdf$/iu.test(url.pathname);

/** On protected tabs Chrome can withhold the URL even after the icon click. */
const hiddenPage = async (api: ActiveTabApi, tabId: number): Promise<ActivePage> => {
  try {
    return await detectPage(api, tabId);
  } catch (error) {
    if (
      error instanceof Error &&
      /^(?:Cannot access a chrome:\/\/ URL|The extensions gallery cannot be scripted)\.?$/u.test(
        error.message,
      )
    ) {
      return { kind: "system" };
    }
    throw error;
  }
};

const originalPathFor = (
  source: null | URL,
  { instance: { entryPath, origin } }: JudgeAddress,
): string => {
  const registration = entryPath.replace(/\/new-client(\.cgi)?$/u, "/new-register$1");
  return source?.origin === origin && source.pathname === registration ? registration : entryPath;
};

export const findActivePage = async (api: ActiveTabApi): Promise<PopupPage> => {
  let tab;
  try {
    [tab] = await api.tabs.query({ active: true, currentWindow: true });
  } catch (error) {
    throw new Error(diagnostic("tabs.query", error));
  }
  const source = URL.parse(tab?.url ?? "");
  if (tab?.id === undefined || (source !== null && isRestricted(source))) {
    return { kind: "system" };
  }
  if (tab.status === "loading") {
    return { kind: "loading" };
  }
  let page;
  try {
    page = await (source === null ? hiddenPage(api, tab.id) : detectPage(api, tab.id));
  } catch (error) {
    const host = source === null ? "" : ` (${source.host})`;
    throw new Error(diagnostic(`scripting.executeScript${host}`, error));
  }
  return page.kind === "contest"
    ? { ...page, originalPath: originalPathFor(source, page.address) }
    : page;
};
