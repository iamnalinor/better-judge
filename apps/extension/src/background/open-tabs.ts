import { hostPattern, parseEntryUrl, participantPath } from "../domain/judge-address.ts";

type Target = { readonly tabId: number };
type Tab = {
  readonly discarded?: boolean | undefined;
  readonly id?: number | undefined;
  readonly url?: string | undefined;
};
type JudgeTab = { readonly pattern: string; readonly tabId: number };

export type OpenTabsApi = {
  readonly permissions: {
    readonly contains: (permissions: { origins: string[] }) => Promise<boolean>;
  };
  readonly scripting: {
    readonly executeScript: (
      injection:
        | { args: [string]; func: (tag: string) => void; target: Target }
        | { files: string[]; target: Target },
    ) => Promise<unknown>;
  };
  readonly tabs: { readonly query: (query: object) => Promise<readonly Tab[]> };
};

export const BANNER_FILE = "/banner.js";
export const BANNER_TAG = "better-judge-banner";

const judgePattern = (address: string): string | undefined => {
  const url = URL.parse(address);
  const instance =
    url === null ? undefined : parseEntryUrl(`${url.origin}${participantPath(url.pathname)}`);
  return instance === undefined ? undefined : hostPattern(instance);
};

/** Loaded eJudge tabs. The browser shows an address only for hosts the extension may access. */
const findJudgeTabs = async ({ tabs }: OpenTabsApi): Promise<JudgeTab[]> => {
  const open = await tabs.query({});
  return open.flatMap(({ discarded = false, id, url = "" }) => {
    const pattern = judgePattern(url);
    return id === undefined || pattern === undefined || discarded ? [] : { tabId: id, pattern };
  });
};

const removeBanner = (tag: string): void => {
  document.querySelector(tag)?.remove();
};

const hideBanner = async ({ scripting }: OpenTabsApi, tabId: number): Promise<void> => {
  await scripting.executeScript({ args: [BANNER_TAG], func: removeBanner, target: { tabId } });
};

/** Takes the banner off the open tabs of one site. */
export const hideBanners = async (api: OpenTabsApi, pattern: string): Promise<void> => {
  const targets = await findJudgeTabs(api);
  await Promise.allSettled(
    targets
      .filter((tab) => tab.pattern === pattern)
      .map(async ({ tabId }) => {
        await hideBanner(api, tabId);
      }),
  );
};

/** Registered scripts run only on new pages, so tabs that are already open get theirs here. */
export const updateOpenTabs = async (
  api: OpenTabsApi,
  hidden: readonly string[],
): Promise<void> => {
  const targets = await findJudgeTabs(api);
  // A tab can close or change its address meanwhile.
  await Promise.allSettled(
    targets.map(async ({ pattern, tabId }) => {
      // A click on the icon opens the tab for a while even after the access has been revoked.
      const isShown =
        !hidden.includes(pattern) && (await api.permissions.contains({ origins: [pattern] }));
      await (isShown
        ? api.scripting.executeScript({ files: [BANNER_FILE], target: { tabId } })
        : hideBanner(api, tabId));
    }),
  );
};
