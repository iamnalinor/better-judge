import { isInsecureUrl } from "@better-judge/transport-ext";

import { checkInjection, type Injections } from "../domain/injection-result.ts";
import { hostPattern, judgeInstance } from "../domain/judge-address.ts";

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
    ) => Promise<Injections>;
  };
  readonly tabs: { readonly query: (query: object) => Promise<readonly Tab[]> };
};

export const BANNER_FILE = "/banner.js";
export const BANNER_TAG = "better-judge-banner";

const judgePattern = (address: string): string | undefined => {
  const url = URL.parse(address);
  const instance = url === null || isInsecureUrl(url) ? undefined : judgeInstance(url);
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

/** Registered scripts run only on new pages, so tabs that are already open get theirs here. */
export const updateOpenTabs = async (
  api: OpenTabsApi,
  hidden: readonly string[],
): Promise<void> => {
  const targets = await findJudgeTabs(api);
  // Wait for every tab before the next update can change the same banners.
  const results = await Promise.allSettled(
    targets.map(async ({ pattern, tabId }) => {
      // A click on the icon opens the tab for a while even after the access has been revoked.
      const isShown =
        !hidden.includes(pattern) && (await api.permissions.contains({ origins: [pattern] }));
      const target = { tabId };
      checkInjection(
        await api.scripting.executeScript(
          isShown
            ? { files: [BANNER_FILE], target }
            : { args: [BANNER_TAG], func: removeBanner, target },
        ),
      );
    }),
  );
  for (const result of results) {
    if (result.status === "rejected") {
      throw result.reason;
    }
  }
};
