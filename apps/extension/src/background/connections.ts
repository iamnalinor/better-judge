import { safeDiagnostic } from "@better-judge/transport-ext";

import type { TabTarget } from "../domain/messages.ts";
import type { SettingsStorage } from "../domain/settings-storage.ts";

import { appSearch } from "../domain/app-address.ts";
import { setAutoOpen } from "../domain/auto-open.ts";
import { hostPattern } from "../domain/judge-address.ts";
import { checkInjection } from "../injection-result.ts";
import { detectContest } from "../popup/active-contest.ts";
import {
  type Intent,
  INTENT_TTL_MS,
  type IntentStorage,
  readIntents,
} from "../storage/connection-intent.ts";
import { hasAccess, type OpenTabsApi, PAGE_FILE } from "./open-tabs.ts";

export type ConnectionApi = OpenTabsApi &
  IntentStorage &
  SettingsStorage & {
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
const hasConnected = async (
  api: ConnectionApi,
  { address, tabId, documentId }: Intent,
): Promise<boolean> => {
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

/** A grant, a write and an explicit popup request may arrive in any order. */
export const createConnections = (api: ConnectionApi, report: (error: unknown) => void) => {
  type Receipt = { readonly expires: number; readonly error?: string };
  const receipts = new Map<string, Receipt>();
  const process = async (intent: Intent & { key: string }, opened: Set<string>): Promise<void> => {
    const { address, key, tabId } = intent;
    const target = JSON.stringify([tabId, intent.documentId, appSearch(address)]);
    const expires = Date.now() + INTENT_TTL_MS;
    try {
      if (!(await hasAccess(api, hostPattern(address.instance)))) {
        return;
      }
      await api.storage.session.remove(key);
      if (!opened.has(target) && !(await hasConnected(api, intent))) {
        receipts.set(key, { expires, error: "The inspected contest is no longer open" });
        return;
      }
      opened.add(target);
      receipts.set(key, { expires });
    } catch (error) {
      receipts.set(key, { expires, error: safeDiagnostic(error) });
      report(error);
    }
  };

  return async (requestId?: string): Promise<void> => {
    for (const [key, receipt] of receipts) {
      if (receipt.expires <= Date.now()) {
        receipts.delete(key);
      }
    }
    const opened = new Set<string>();
    const intents = await readIntents(api);
    for (const intent of intents) {
      await process(intent, opened);
    }
    if (requestId === undefined) {
      return;
    }
    const receipt = receipts.get(requestId);
    if (receipt === undefined || receipt.error !== undefined) {
      throw new Error(receipt?.error ?? "storage.session: connection-intent missing");
    }
  };
};
