import type { JudgeAddress } from "../domain/judge-address.ts";
import type { Intent } from "../storage/connection-intent.ts";

import { type ActivePage, parsePageReport } from "../domain/page-report.ts";
import { checkInjection, type Injections } from "../injection-result.ts";

export type ActiveTabApi = {
  readonly scripting: {
    readonly executeScript: (injection: {
      files: string[];
      target: { tabId: number };
    }) => Promise<Injections>;
  };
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

const detectPage = async (
  api: Pick<ActiveTabApi, "scripting">,
  tabId: number,
): Promise<ActivePage> => {
  const injection = checkInjection(
    await api.scripting.executeScript({
      files: ["/detect.js"],
      target: { tabId },
    }),
  );
  if (injection === null || injection === undefined) {
    return { kind: "system" };
  }
  const page = parsePageReport(injection.result, tabId);
  return page.kind === "contest" && injection.documentId !== undefined
    ? { ...page, documentId: injection.documentId }
    : page;
};

export const detectContest = async (
  api: Pick<ActiveTabApi, "scripting">,
  tabId: number,
): Promise<Extract<ActivePage, { kind: "contest" }> | undefined> => {
  const page = await detectPage(api, tabId);
  return page.kind === "contest" ? page : undefined;
};

export type FoundPage = Extract<ActivePage, { kind: "contest" }> &
  Intent & { readonly originalPath: string };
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
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  const source = URL.parse(tab?.url ?? "");
  if (tab?.id === undefined || (source !== null && isRestricted(source))) {
    return { kind: "system" };
  }
  if (tab.status === "loading") {
    return { kind: "loading" };
  }
  const page = await (source === null ? hiddenPage(api, tab.id) : detectPage(api, tab.id));
  return page.kind === "contest"
    ? { ...page, tabId: tab.id, originalPath: originalPathFor(source, page.address) }
    : page;
};
