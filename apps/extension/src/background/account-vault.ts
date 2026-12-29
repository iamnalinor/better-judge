import type { SettingsStorage } from "../domain/settings-storage.ts";

import { parseAppAddress } from "../domain/app-address.ts";
import { accountStorageKey, APP_PREFIX } from "../domain/app-keys.ts";
import { hostPattern, isJudgeServer } from "../domain/judge-address.ts";
import { type AccountWriteResult, isRecord, type ParsedMessage } from "../domain/messages.ts";
import { hasAccess, type OpenTabsApi } from "./open-tabs.ts";

type BackgroundApi = SettingsStorage &
  Pick<OpenTabsApi, "permissions"> & {
    readonly storage: { readonly local: { readonly remove: (key: string) => Promise<void> } };
  };

const openKeys = async (): Promise<IDBDatabase> =>
  await new Promise((resolve, reject) => {
    const request = indexedDB.open("better-judge-keys", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("keys");
    };
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.addEventListener("error", () => {
      reject(new Error("Cannot open session key store"));
    });
  });

// Only the background uses its extension-origin IndexedDB. Never export the key into storage.local.
const sessionKey = async (): Promise<CryptoKey> => {
  const database = await openKeys();
  try {
    const transaction = database.transaction("keys", "readonly");
    const existing = await new Promise<unknown>((resolve, reject) => {
      const request = transaction.objectStore("keys").get("account");
      request.onsuccess = () => {
        resolve(request.result);
      };
      request.addEventListener("error", () => {
        reject(new Error("Cannot read session key"));
      });
    });
    if (existing instanceof CryptoKey) {
      return existing;
    }
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
      "encrypt",
      "decrypt",
    ]);
    await new Promise<void>((resolve, reject) => {
      const write = database.transaction("keys", "readwrite");
      write.oncomplete = () => {
        resolve();
      };
      write.addEventListener("abort", () => {
        reject(new Error("Cannot persist session key"));
      });
      write.objectStore("keys").add(key, "account");
    });
    return key;
  } finally {
    database.close();
  }
};

const encoder = new TextEncoder();
const seal = async (name: string, value: string) => {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(name) },
    await sessionKey(),
    encoder.encode(value),
  );
  return { iv: [...iv], data: [...new Uint8Array(data)] };
};

const unseal = async (name: string, value: unknown): Promise<null | string> => {
  if (!isRecord(value) || !Array.isArray(value["iv"]) || !Array.isArray(value["data"])) {
    return null;
  }
  const key = await sessionKey();
  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: new Uint8Array(value["iv"]), additionalData: encoder.encode(name) },
      key,
      new Uint8Array(value["data"]),
    );
    return new TextDecoder().decode(plaintext);
  } catch {
    // Includes a replaced record or a deleted profile key. Never accept unauthenticated data.
    return null;
  }
};

type Request = Extract<ParsedMessage, { type: "account-read" | "account-write" }>;
export const accountRequest = async (
  api: BackgroundApi,
  message: Request,
  url = "",
): Promise<AccountWriteResult | false | { readonly account: null | string }> => {
  const denied = (): AccountWriteResult | false =>
    message.type === "account-write" ? { ok: false, reason: "denied" } : false;
  const parsed = parseAppAddress(new URL(url).search);
  if (parsed.kind !== "ok" || !isJudgeServer(new URL(parsed.address.instance.origin))) {
    return denied();
  }
  const { instance } = parsed.address;
  const name = APP_PREFIX + accountStorageKey(instance);
  if (!(await hasAccess(api, hostPattern(instance)))) {
    return denied();
  }
  const stored = await api.storage.local.get(name);
  const current = await unseal(name, stored[name]);
  if (message.type === "account-read") {
    return { account: current };
  }
  if (current !== message.previous) {
    return { ok: false, reason: "conflict", account: current };
  }
  return (await hasStoredAccount(api, instance, message.value))
    ? { ok: true }
    : { ok: false, reason: "denied" };
};

const hasStoredAccount = async (
  api: BackgroundApi,
  instance: Parameters<typeof accountStorageKey>[0],
  value: null | string,
) => {
  const name = APP_PREFIX + accountStorageKey(instance);
  const { local } = api.storage;
  if (value === null) {
    await local.remove(name);
  } else {
    const encrypted = await seal(name, value);
    if (!(await hasAccess(api, hostPattern(instance)))) {
      return false;
    }
    await local.set({ [name]: encrypted });
  }
  return true;
};
