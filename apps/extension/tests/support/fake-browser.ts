import type { BackgroundApi } from "../../src/background/start-background.ts";
import type { Answer } from "../../src/domain/messages.ts";

const createEvent = <Arguments extends unknown[], Result = void>() => {
  const listeners: ((...args: Arguments) => Result)[] = [];
  return {
    addListener: (listener: (...args: Arguments) => Result) => {
      listeners.push(listener);
    },
    removeListener: (listener: (...args: Arguments) => Result) => {
      const index = listeners.indexOf(listener);
      if (index !== -1) {
        listeners.splice(index, 1);
      }
    },
    emit: (...args: Arguments): Result[] => listeners.map((listener) => listener(...args)),
    listeners,
  };
};

const reply = async <Value>(value: Value): Promise<Value> => {
  await Promise.resolve();
  return value;
};

export const EXTENSION_URL = "chrome-extension://better-judge";

export const createLocalArea = (initial: Record<string, unknown> = {}) => {
  type Changes = Record<string, { oldValue?: unknown; newValue?: unknown }>;
  const saved = new Map(Object.entries(initial));
  const onChanged = createEvent<[Changes]>();
  const delayed: Changes[] = [];
  let isPaused = false;
  const notify = (changes: Changes): void => {
    if (isPaused) {
      delayed.push(changes);
    } else {
      onChanged.emit(changes);
    }
  };
  const accessLevels: string[] = [];
  const local = {
    onChanged,
    get: async (key: null | string): Promise<Record<string, unknown>> => {
      if (key === null) {
        return await reply(Object.fromEntries(saved));
      }
      return await reply(saved.has(key) ? { [key]: saved.get(key) } : {});
    },
    remove: async (keys: string | string[]) => {
      await Promise.resolve();
      const changes: Changes = {};
      const list = Array.isArray(keys) ? keys : [keys];
      for (const key of list) {
        const oldValue = saved.get(key);
        if (saved.delete(key)) {
          changes[key] = { oldValue };
        }
      }
      if (Object.keys(changes).length > 0) {
        notify(changes);
      }
    },
    set: async (items: Record<string, unknown>) => {
      await Promise.resolve();
      const changes: Changes = {};
      for (const [key, newValue] of Object.entries(items)) {
        changes[key] = { ...(saved.has(key) && { oldValue: saved.get(key) }), newValue };
        saved.set(key, newValue);
      }
      notify(changes);
    },
    setAccessLevel: async ({ accessLevel }: { readonly accessLevel: string }) => {
      await Promise.resolve();
      accessLevels.push(accessLevel);
    },
  };
  return {
    accessLevels,
    local,
    saved,
    pauseEvents: () => {
      isPaused = true;
    },
    resumeEvents: () => {
      isPaused = false;
      for (const changes of delayed.splice(0)) {
        onChanged.emit(changes);
      }
    },
  };
};

/** An in-memory browser that rejects what real ones reject, such as a repeated script id. */
export const createFakeBrowser = (initial: readonly string[] = ["https://contest.solutions/*"]) => {
  type Script = Parameters<BackgroundApi["scripting"]["registerContentScripts"]>[0][number];
  const origins = new Set(initial);
  const session = new Map<string, unknown>();
  const scripts = new Map<string, Script>();
  const onChanged = createEvent<[Record<string, { newValue?: unknown }>]>();
  const { accessLevels, local: localArea, saved: local } = createLocalArea();
  const tabs: { id: number; url?: string; discarded?: boolean }[] = [];
  const injected: { tabId: number; script: string }[] = [];

  const createdTabs: { readonly url: string }[] = [];
  const receivers = new Map<number, string | undefined>();
  const sent: unknown[] = [];
  const page: { login: unknown } = { login: undefined };
  const rules: unknown[] = [];
  const calls: string[] = [];
  const store = (script: Script | undefined, shouldExist: boolean) => {
    if (script === undefined || scripts.has(script.id) !== shouldExist) {
      throw new Error("Content script id conflict");
    }
    scripts.set(script.id, script);
  };
  const api = {
    declarativeNetRequest: {
      updateSessionRules: async (update: unknown) => {
        await Promise.resolve();
        rules.push(update);
      },
    },
    permissions: {
      remove: async (request: { origins: string[] }) => {
        for (const origin of request.origins) {
          origins.delete(origin);
        }
        return await reply(true);
      },
      contains: async (request: { origins: string[] }) =>
        await reply(
          request.origins.every(
            (origin) =>
              origins.has(origin) || (origin.startsWith("https://") && origins.has("https://*/*")),
          ),
        ),
      getAll: async () => await reply({ origins: [...origins] }),
      onAdded: createEvent<[{ origins: string[] }]>(),
      onRemoved: createEvent<[{ origins: string[] }]>(),
    },
    runtime: {
      getURL: (path: string) => `${EXTENSION_URL}${path}`,
      id: "better-judge",
      sendMessage: async (_message: unknown): Promise<unknown> => await reply(true),
      onInstalled: createEvent<[{ readonly reason?: string }?]>(),
      onMessage: createEvent<
        [
          unknown,
          { id?: string; tab?: { id?: number; url?: string }; url?: string },
          (answer: Answer) => void,
        ],
        boolean
      >(),
      onStartup: createEvent<[]>(),
    },
    scripting: {
      executeScript: async (injection: {
        files?: string[];
        func?: (tag: string) => void;
        target: { tabId: number; documentIds?: string[] };
      }) => {
        await Promise.resolve();
        const script = injection.files?.join(" ") ?? injection.func?.name ?? "";
        injected.push({ tabId: injection.target.tabId, script });
        if (script === "/page.js") {
          // A repeat injection into the same tab does not remove a document-specific listener.
          receivers.set(
            injection.target.tabId,
            injection.target.documentIds?.[0] ?? receivers.get(injection.target.tabId),
          );
        }
        return [] as { result?: unknown; error?: unknown; documentId?: string }[];
      },
      getRegisteredContentScripts: async ({ ids }: { ids: string[] }) =>
        await reply([...scripts.values()].filter(({ id }) => ids.includes(id))),
      registerContentScripts: async ([script]: Script[]) => {
        await Promise.resolve();
        calls.push("register");
        store(script, false);
      },
      updateContentScripts: async ([script]: Script[]) => {
        await Promise.resolve();
        calls.push("update");
        store(script, true);
      },
      unregisterContentScripts: async ({ ids }: { ids: string[] }) => {
        await Promise.resolve();
        calls.push("unregister");
        for (const id of ids) {
          scripts.delete(id);
        }
      },
    },
    storage: {
      local: localArea,
      session: {
        onChanged,
        get: async () => await reply(Object.fromEntries(session)),
        remove: async (key: string) => {
          await Promise.resolve();
          session.delete(key);
        },
        set: async (items: Record<string, unknown>) => {
          await Promise.resolve();
          for (const [key, value] of Object.entries(items)) {
            session.set(key, value);
            onChanged.emit({ [key]: { newValue: value } });
          }
        },
      },
    },
    tabs: {
      create: async (options: { readonly url: string }) => {
        await Promise.resolve();
        createdTabs.push(options);
        return options;
      },
      get: async (id: number) => await reply({ url: tabs.find((tab) => tab.id === id)?.url }),
      query: async (query: object) => await reply("active" in query ? tabs.slice(-1) : tabs),
      sendMessage: async (
        tabId: number,
        message: unknown,
        options?: { documentId?: string; frameId?: number },
      ) => {
        const { type } = message as { type: string };
        sent.push([tabId, message, options]);
        if (type === "take-login") {
          return await reply(page.login);
        }
        if (
          type === "replace" &&
          (!receivers.has(tabId) ||
            (options?.documentId !== undefined && receivers.get(tabId) !== options.documentId))
        ) {
          throw new Error("Missing page listener");
        }
        injected.push({ tabId, script: type });
        return await reply(true);
      },
    },
  } satisfies BackgroundApi;
  return {
    accessLevels,
    api,
    createdTabs,
    page,
    sent,
    calls,
    injected,
    local,
    origins,
    rules,
    scripts,
    session,
    tabs,
  };
};
