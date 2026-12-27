import type { SettingsStorage } from "../domain/settings-storage.ts";

import { detectPage } from "../detect-page.ts";
import { appSearch } from "../domain/app-address.ts";
import { hostPattern } from "../domain/judge-address.ts";
import { checkInjection } from "../injection-result.ts";
import { type Intent, type IntentStorage, readIntents } from "../storage/connection-intent.ts";
import { sendTabCommand } from "../tab-command.ts";
import { hasAccess, type OpenTabsApi, PAGE_FILE } from "./open-tabs.ts";

export type ConnectionApi = OpenTabsApi &
  IntentStorage &
  SettingsStorage & {
    readonly tabs: {
      readonly get: (id: number) => Promise<{ readonly url?: string | undefined }>;
    };
  };

const isSameTarget = (a: Intent, b: Intent) =>
  a.tabId === b.tabId &&
  a.token === b.token &&
  a.documentId === b.documentId &&
  appSearch(a.address) === appSearch(b.address);

const isCurrent = async (api: ConnectionApi, intent: Intent): Promise<boolean> => {
  const { waiting } = await readIntents(api);
  return waiting.some(({ key }) => key === intent.key) && intent.expiresAt > Date.now();
};

/** Recheck the whole server path and contest. A new page on the same origin is not enough. */
const inspect = async (api: ConnectionApi, { address, tabId, documentId, token }: Intent) => {
  if (!(await hasAccess(api, hostPattern(address.instance)))) {
    throw new Error("Missing host permission");
  }
  const { url = "" } = await api.tabs.get(tabId);
  if (URL.parse(url)?.origin !== address.instance.origin) {
    throw new Error("The inspected tab is no longer open");
  }
  const current = await detectPage(api, tabId);
  if (
    current.kind !== "contest" ||
    current.token !== token ||
    appSearch(current.address) !== appSearch(address) ||
    (documentId !== undefined && current.documentId !== documentId)
  ) {
    throw new Error("The inspected contest is no longer open");
  }
  return current;
};

const connect = async (api: ConnectionApi, intent: Intent): Promise<void> => {
  const { address, tabId, expiresAt, key } = intent;
  const current = await inspect(api, intent);
  if (!(await isCurrent(api, intent))) {
    throw new Error("Connection cancelled");
  }
  const target = {
    tabId,
    ...(current.documentId !== undefined && { documentIds: [current.documentId] }),
  };
  checkInjection(await api.scripting.executeScript({ files: [PAGE_FILE], target }));
  if (!(await hasAccess(api, hostPattern(address.instance))) || !(await isCurrent(api, intent))) {
    throw new Error("Connection cancelled");
  }
  await sendTabCommand(api, current, { type: "replace", requestId: key, expiresAt });
};

const deliver = async (api: ConnectionApi, intent: Intent): Promise<void> => {
  const { key, expiresAt } = intent;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error("Connection expired"));
    }, expiresAt - Date.now());
  });
  try {
    await Promise.race([connect(api, intent), deadline]);
    const { waiting } = await readIntents(api);
    const receipts = waiting
      .filter((item) => isSameTarget(item, intent) && item.expiresAt <= expiresAt)
      .map((item) => [item.key, { done: true, expiresAt: item.expiresAt }] as const);
    await api.storage.session.set(Object.fromEntries(receipts));
  } catch (error) {
    await api.storage.session.remove(key);
    throw error;
  } finally {
    clearTimeout(timer);
  }
};

/** A grant has no request id. Only the newest prompt in the active tab may act without its popup. */
const granted = async (
  api: ConnectionApi,
  waiting: readonly Intent[],
): Promise<Intent | undefined> => {
  const [active] = await api.tabs.query({ active: true, lastFocusedWindow: true });
  const candidates = waiting.filter(({ tabId }) => tabId === active?.id);
  const [latest] = candidates.toSorted((a, b) => b.expiresAt - a.expiresAt);
  if (latest === undefined) {
    await Promise.all(
      waiting.map(async (item) => {
        if (await hasAccess(api, hostPattern(item.address.instance))) {
          await api.storage.session.remove(item.key);
        }
      }),
    );
    return undefined;
  }
  if (!(await hasAccess(api, hostPattern(latest.address.instance)))) {
    return undefined;
  }
  const pattern = hostPattern(latest.address.instance);
  const others = waiting.filter(
    (item) => !isSameTarget(latest, item) && hostPattern(item.address.instance) === pattern,
  );
  if (others.some((item) => item.expiresAt >= latest.expiresAt)) {
    return undefined;
  }
  await Promise.all(
    others.map(async ({ key }) => {
      await api.storage.session.remove(key);
    }),
  );
  return latest;
};

/** Each request waits for its own document, never for a different tab or the settings queue. */
export const createConnections = (
  api: ConnectionApi,
  report?: (tabId: number, error: unknown) => void,
) => {
  const running = new Map<string, Promise<void>>();
  const find = async (requestId?: string): Promise<Intent | undefined> => {
    const { waiting, completed } = await readIntents(api);
    if (requestId === undefined && waiting.length === 0) {
      return undefined;
    }
    const intent =
      requestId === undefined
        ? await granted(
            api,
            waiting.filter(({ key }) => !running.has(key)),
          )
        : waiting.find(({ key }) => key === requestId);
    if (intent === undefined && requestId !== undefined && !completed.has(requestId)) {
      throw new Error("storage.session: connection-intent missing");
    }
    return intent;
  };
  return async (requestId?: string): Promise<void> => {
    const intent = await find(requestId);
    if (intent === undefined) {
      return;
    }
    const { key } = intent;
    const task = running.get(key) ?? deliver(api, intent);
    running.set(key, task);
    try {
      await task;
    } catch (error) {
      if (requestId !== undefined) {
        throw error;
      }
      report?.(intent.tabId, error);
    } finally {
      running.delete(key);
    }
  };
};
