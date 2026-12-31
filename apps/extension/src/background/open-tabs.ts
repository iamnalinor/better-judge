import { detectLocale, isLocale } from "@better-judge/app-shell";
import { isInsecureUrl } from "@better-judge/transport-ext";

import { hostPattern, isParticipantPath, judgeInstance } from "../domain/judge-address.ts";
import { LANGUAGE_KEY } from "../domain/locale.ts";
import { checkInjection, type Injections } from "../injection-result.ts";

type Target = { readonly tabId: number; readonly documentIds?: string[] };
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
    readonly executeScript: (injection: { files: string[]; target: Target }) => Promise<Injections>;
  };
  readonly tabs: {
    readonly query: (query: object) => Promise<readonly Tab[]>;
    readonly sendMessage: (
      id: number,
      message: unknown,
      options?: { documentId?: string; frameId?: number },
    ) => Promise<unknown>;
  };
};

export const hasAccess = async (
  { permissions }: Pick<OpenTabsApi, "permissions">,
  pattern: string,
): Promise<boolean> => await permissions.contains({ origins: [pattern] });

export const PAGE_FILE = "/page.js";
export const BANNER_TAG = "better-judge-banner";

const judgePattern = (address: string): string | undefined => {
  const url = URL.parse(address);
  const instance =
    url === null || !isParticipantPath(url.pathname) || isInsecureUrl(url)
      ? undefined
      : judgeInstance(url);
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

export const isBroadPattern = (pattern: string): boolean =>
  pattern === "<all_urls>" || pattern.includes("://*");

/** After revocation even the tab URL can be hidden. Ask each top document to recheck its own effective access. */
export const revokeTabs = async (api: OpenTabsApi): Promise<void> => {
  const tabs = await api.tabs.query({});
  await Promise.allSettled(
    tabs.flatMap(({ id }) =>
      id === undefined ? [] : [api.tabs.sendMessage(id, { type: "revoke" }, { frameId: 0 })],
    ),
  );
};

/** Registered scripts run only on new pages. Existing tabs need the listener even without a banner. */
export const updateOpenTabs = async (api: OpenTabsApi): Promise<void> => {
  const targets = await findJudgeTabs(api);
  const results = await Promise.allSettled(
    targets.map(async ({ pattern, tabId }) => {
      if (await hasAccess(api, pattern)) {
        checkInjection(
          await api.scripting.executeScript({ files: [PAGE_FILE], target: { tabId } }),
        );
      }
    }),
  );
  for (const result of results) {
    if (result.status === "rejected") {
      throw result.reason;
    }
  }
};

/** Pushes banner visibility updates to open tabs without exposing storage.local to content scripts. */
export const notifyBannerSetting = async (
  api: OpenTabsApi,
  pattern: string,
  isHidden: boolean,
): Promise<void> => {
  const openTabs = await findJudgeTabs(api);
  const targets = openTabs.filter((tab) => tab.pattern === pattern);
  await Promise.allSettled(
    targets.map(
      async ({ tabId }) =>
        await api.tabs.sendMessage(tabId, { type: "banner-setting", isHidden }, { frameId: 0 }),
    ),
  );
};

type LanguageWatchApi = OpenTabsApi & {
  readonly storage: {
    readonly local: {
      readonly onChanged: {
        readonly addListener: (
          listener: (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>) => void,
        ) => void;
      };
    };
  };
};

/** Broadcasts interface language changes to open judge tabs in strict order. */
export const watchLanguage = (
  api: LanguageWatchApi,
  run: (operation: Promise<void>) => Promise<void>,
): void => {
  let revision = 0;
  let queue: Promise<void> = Promise.resolve();
  api.storage.local.onChanged.addListener((changes) => {
    const change = changes[LANGUAGE_KEY];
    const previous = isLocale(change?.oldValue)
      ? change.oldValue
      : detectLocale(navigator.languages);
    const next = change?.newValue;
    if (next === previous || !isLocale(next)) {
      return;
    }
    const current = revision + 1;
    revision = current;
    const previousTask = queue;
    const task = (async () => {
      try {
        await previousTask;
      } catch {
        // Deliver newer language updates even if an earlier broadcast failed.
      }
      if (revision !== current) {
        return;
      }
      const tabs = await findJudgeTabs(api);
      if (revision !== current) {
        return;
      }
      await Promise.allSettled(
        tabs.map(({ tabId }) =>
          api.tabs.sendMessage(tabId, { type: "interface-language", locale: next }, { frameId: 0 }),
        ),
      );
    })();
    queue = task;
    void run(task);
  });
};
