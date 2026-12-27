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
export type PopupPage =
  | Exclude<ActivePage, { kind: "contest" | "unknown" }>
  | FoundPage
  | { readonly kind: "unknown"; readonly url?: string };

const isPrivate = (pair: string): boolean => {
  const separator = pair.indexOf("=");
  if (separator === -1) {
    return false;
  }
  const name = pair.slice(0, separator).toLowerCase().replaceAll(/[-_]/gu, "");
  return (
    /^(?:ejsid|sid|session|sessionid|phpsessid|jsessionid|password|passwd|secret|auth|cookie|hseallowance)$/u.test(
      name,
    ) || /^(?:session|access|refresh|id|auth|csrf)?token$/u.test(name)
  );
};

// Inspect decoded names and embedded redirects, but preserve the spelling of unrelated parameters.
const publicParams = (raw: string): string =>
  raw
    .split("&")
    .filter((part) => {
      const decoded = new URLSearchParams(`part=${part}`).get("part") ?? "";
      return decoded.split(/[?&#;]/u).every((pair) => !isPrivate(pair));
    })
    .join("&");

const publicAddress = ({ origin, pathname, search, hash }: URL): string => {
  const url = new URL(`${origin}${pathname}`);
  url.search = publicParams(search.slice(1));
  const fragment = hash.slice(1);
  const split = fragment.indexOf("?");
  const route = split === -1 ? "" : publicParams(fragment.slice(0, split));
  const params = publicParams(fragment.slice(split + 1));
  const suffix = params === "" || split === -1 ? params : `?${params}`;
  url.hash = route + suffix;
  return url.href;
};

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

const queryTab = async (api: ActiveTabApi, signal?: AbortSignal) => {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  signal?.throwIfAborted();
  return tab;
};

const activeTab = async (api: ActiveTabApi, signal?: AbortSignal) => {
  const initial = await queryTab(api, signal);
  const id = initial?.id;
  if (id === undefined || initial?.status !== "loading") {
    return initial;
  }
  const loaded = await waitForLoad(api, id, signal);
  return loaded === null ? initial : loaded;
};

const waitForLoad = async (api: ActiveTabApi, id: number, signal?: AbortSignal) => {
  const timeout = Promise.withResolvers<null>();
  const limit = setTimeout(() => {
    timeout.resolve(null);
  }, LOAD_TIMEOUT_MS);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const poll = async () => {
    await new Promise<void>((resolve) => {
      timer = setTimeout(resolve, POLL_MS);
    });
    signal?.throwIfAborted();
    return await queryTab(api, signal);
  };
  try {
    for (;;) {
      const current = await Promise.race([poll(), timeout.promise]);
      if (current === null) {
        return null;
      }
      if (current?.id !== id) {
        return;
      }
      if (current.status !== "loading") {
        return current;
      }
    }
  } finally {
    clearTimeout(limit);
    clearTimeout(timer);
  }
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
  return popupPage(page, source);
};

const popupPage = (page: ActivePage, source: null | URL): PopupPage => {
  if (source !== null && page.kind === "unknown") {
    return { kind: "unknown", url: publicAddress(source) };
  }
  return page.kind === "contest"
    ? { ...page, originalPath: originalPathFor(source, page.address) }
    : page;
};
