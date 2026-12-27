import type { TabTarget } from "../domain/messages.ts";
import type { SettingsStorage } from "../domain/settings-storage.ts";

import { appSearch } from "../domain/app-address.ts";
import { setAutoOpen } from "../domain/auto-open.ts";
import { hostPattern } from "../domain/judge-address.ts";
import { checkInjection } from "../injection-result.ts";
import { detectContest } from "../popup/active-contest.ts";
import { type Intent, type IntentStorage, readIntents } from "../storage/connection-intent.ts";
import { hasAccess, type OpenTabsApi, PAGE_FILE } from "./open-tabs.ts";

export type ConnectionApi = OpenTabsApi & IntentStorage & SettingsStorage & {
  readonly tabs: {
    readonly get: (id: number) => Promise<{ readonly url?: string | undefined }>;
  };
};

export const replaceInTab = async (
  api: OpenTabsApi,
  { tabId, documentId, search }: TabTarget & { search: string },
): Promise<void> => {
  const options = documentId === undefined ? {} : { documentId };
  const result = await api.tabs.sendMessage(tabId, { type: "replace", search }, options);
  if (result !== true) {
    throw new Error(`tabs.sendMessage(replace): ${String(result)}`);
  }
};

/** Recheck the whole server path and contest. A new page on the same origin is not enough. */
const connect = async (api: ConnectionApi, { address, tabId, documentId }: Intent): Promise<boolean> => {
  const { url = "" } = await api.tabs.get(tabId);
  if (URL.parse(url)?.origin !== address.instance.origin) {
    return false;
  }
  const current = await detectContest(api, tabId);
  const search = appSearch(address);
  if (
    current === undefined ||
    appSearch(current.address) !== search ||
    (documentId !== undefined && current.documentId !== documentId)
  ) {
    return false;
  }
  await setAutoOpen(api, hostPattern(address.instance), true);
  // A grant can be newer than the page. Wait for this listener only.
  checkInjection(await api.scripting.executeScript({ files: [PAGE_FILE], target: { tabId } }));
  await replaceInTab(api, { ...current, search });
  return true;
};

export const finishConnections = async (
  api: ConnectionApi,
  onError: (error: unknown) => void,
): Promise<void> => {
  const opened = new Set<number>();
  for (const intent of await readIntents(api)) {
    try {
      if (!(await hasAccess(api, hostPattern(intent.address.instance)))) {
        continue;
      }
      await api.storage.session.remove(intent.key);
      if (!opened.has(intent.tabId) && (await connect(api, intent))) {
        opened.add(intent.tabId);
      }
    } catch (error) {
      onError(error);
    }
  }
};
