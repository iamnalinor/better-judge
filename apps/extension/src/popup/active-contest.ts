import type { JudgeAddress } from "../domain/judge-address.ts";
import type { Intent } from "../storage/connection-intent.ts";

import { type ActivePage, parsePageReport } from "../domain/page-report.ts";

export type ActiveTabApi = {
  readonly scripting: {
    readonly executeScript: (injection: {
      files: string[];
      target: { tabId: number };
    }) => Promise<readonly (null | { readonly result?: unknown; readonly error?: unknown })[]>;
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

/** The error crosses from the page, so it can arrive as a plain object with a message. */
const injectionError = (error: unknown): Error => {
  if (error instanceof Error) {
    return error;
  }
  const reason =
    typeof error === "object" && error !== null && "message" in error ? error.message : error;
  return new Error(typeof reason === "string" ? reason : "Unknown error");
};

const detectPage = async (
  api: Pick<ActiveTabApi, "scripting">,
  tabId: number,
): Promise<ActivePage> => {
  const [injection] = await api.scripting.executeScript({
    files: ["/detect.js"],
    target: { tabId },
  });
  if (injection?.error !== undefined) {
    throw injectionError(injection.error);
  }
  return injection === null || injection === undefined
    ? { kind: "system" }
    : parsePageReport(injection.result);
};

export const detectContest = async (
  api: Pick<ActiveTabApi, "scripting">,
  tabId: number,
): Promise<JudgeAddress | undefined> => {
  const page = await detectPage(api, tabId);
  return page.kind === "contest" ? page.address : undefined;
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

const originalPathFor = (
  source: URL | null,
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
  const page = await detectPage(api, tab.id);
  if (page.kind !== "contest") {
    return page;
  }
  return { ...page, tabId: tab.id, originalPath: originalPathFor(source, page.address) };
};
