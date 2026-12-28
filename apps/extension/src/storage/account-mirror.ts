import { browser } from "@wxt-dev/browser";

import { backgroundReply } from "../background-reply.ts";
import { APP_PREFIX } from "../domain/app-keys.ts";
import { type ExtensionMessage, isRecord } from "../domain/messages.ts";
import { createStorage } from "./web-storage.ts";

type AccountMessage = Extract<ExtensionMessage, { type: "account-read" | "account-write" }>;
const request = async (message: AccountMessage) =>
  backgroundReply(await browser.runtime.sendMessage(message));
const mirrors = new WeakMap<Storage, Storage>();
const readers = new WeakMap<Storage, () => Promise<void>>();
export const refreshAccount = async (local: Storage): Promise<void> => {
  await readers.get(local)?.();
};
export const accountMirror = (local: Storage): Storage => mirrors.get(local) ?? local;

/** Plaintext lives in this document's private mirror, never on window.localStorage.
The background compares the previous snapshot inside its revocation queue. */
export const installAccountMirror = async (
  local: Storage,
  name: string,
  report: (error?: string) => void,
) => {
  const items = new Map<string, string>();
  let revision = 0;
  let pending = 0;
  const read = async (): Promise<void> => {
    const started = ++revision;
    const result = await request({ type: "account-read" });
    if (started !== revision || pending > 0) {
      return;
    }
    const value = isRecord(result) ? result["account"] : null;
    const previous = items.get(name);
    if (typeof value === "string") {
      items.set(name, value);
    } else {
      items.delete(name);
    }
    if (items.get(name) !== previous) {
      globalThis.dispatchEvent(new StorageEvent("storage", { key: name }));
    }
  };
  const refresh = async (): Promise<void> => {
    try {
      await read();
    } catch {
      report("Не удалось прочитать сессию eJudge");
    }
  };
  const save = async (value: null | string, previous: null | string): Promise<void> => {
    pending += 1;
    revision += 1;
    try {
      await request({ type: "account-write", value, previous });
      report();
    } catch {
      report("Не удалось сохранить сессию eJudge");
    } finally {
      pending -= 1;
      if (pending === 0) {
        await refresh();
      }
    }
  };
  readers.set(local, read);
  mirrors.set(
    local,
    createStorage(items, (_key, value, previous) => {
      void save(value, previous);
    }),
  );
  const key = APP_PREFIX + name;
  browser.storage.local.onChanged.addListener((changes) => {
    if (pending === 0 && Object.hasOwn(changes, key)) {
      void refresh();
    }
  });
  if (Object.hasOwn(await browser.storage.local.get<Record<string, unknown>>(key), key)) {
    await refresh();
  }
};
