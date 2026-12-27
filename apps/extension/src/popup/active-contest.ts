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

const checkPage = async <T>(operation: string, check: () => Promise<T>): Promise<T> => {
  try {
    return await check();
  } catch (error) {
    throw new Error(diagnostic(operation, error), { cause: error });
  }
};

const LOAD_TIMEOUT_MS = 3000;
const POLL_MS = 200;

const activeTab = async (api: ActiveTabApi, signal?: AbortSignal) => {
  const query = async () => {
    const [tab] = await api.tabs.query({ active: true, currentWindow: true });
    signal?.throwIfAborted();
    return tab;
  };
  const initial = await query();
  const id = initial?.id;
  if (id === undefined || initial?.status !== "loading") {
    return initial;
  }
  const until = Date.now() + LOAD_TIMEOUT_MS;
  let tab = initial;
  while (tab.status === "loading" && Date.now() < until) {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, POLL_MS);
    });
    signal?.throwIfAborted();
    const current = await query();
    if (current?.id !== id) {
      return undefined;
    }
    tab = current;
  }
  return tab;
};

export const findActivePage = async (
  api: ActiveTabApi,
  signal?: AbortSignal,
): Promise<PopupPage> => {
  const tab = await checkPage("tabs.query", async () => await activeTab(api, signal));
  const source = URL.parse(tab?.url ?? "");
  if (tab?.id === undefined || (source !== null && isRestricted(source))) {
    return { kind: "system" };
  }
  if (tab.status === "loading") {
    return { kind: "loading" };
  }
  const host = source === null ? "" : ` (${source.host})`;
  const tabId = tab.id;
  const page = await checkPage(
    `scripting.executeScript${host}`,
    async () => await (source === null ? hiddenPage(api, tabId) : detectPage(api, tabId)),
  );
  return page.kind === "contest"
    ? { ...page, originalPath: originalPathFor(source, page.address) }
    : page;
};
