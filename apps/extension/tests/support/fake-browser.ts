import type { BackgroundApi } from "../../src/background/start-background.ts";

const createEvent = <Arguments extends unknown[]>() => {
  const listeners: ((...args: Arguments) => void)[] = [];
  return {
    addListener: (listener: (...args: Arguments) => void) => {
      listeners.push(listener);
    },
    emit: (...args: Arguments) => {
      for (const listener of listeners) {
        listener(...args);
      }
    },
    listeners,
  };
};

const reply = async <Value>(value: Value): Promise<Value> => {
  await Promise.resolve();
  return value;
};

export const EXTENSION_URL = "chrome-extension://better-judge";

/** An in-memory browser that rejects what real ones reject, such as a repeated script id. */
export const createFakeBrowser = (initial: readonly string[] = ["https://contest.solutions/*"]) => {
  type Script = Parameters<BackgroundApi["scripting"]["registerContentScripts"]>[0][number];
  const origins = new Set(initial);
  const session = new Map<string, unknown>();
  const scripts = new Map<string, Script>();
  const opened: string[] = [];
  const calls: string[] = [];
  const store = (script: Script | undefined, shouldExist: boolean) => {
    if (script === undefined || scripts.has(script.id) !== shouldExist) {
      throw new Error("Content script id conflict");
    }
    scripts.set(script.id, script);
  };
  const api = {
    permissions: {
      contains: async (request: { origins: string[] }) =>
        await reply(request.origins.every((origin) => origins.has(origin))),
      getAll: async () => await reply({ origins: [...origins] }),
      onAdded: createEvent<[]>(),
      onRemoved: createEvent<[]>(),
    },
    runtime: {
      getURL: (path: string) => `${EXTENSION_URL}${path}`,
      id: "better-judge",
      onInstalled: createEvent<[]>(),
      onMessage: createEvent<[unknown, { id?: string; tab?: object; url?: string }]>(),
      onStartup: createEvent<[]>(),
    },
    scripting: {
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
      session: {
        get: async (key: string) =>
          await reply(session.has(key) ? { [key]: session.get(key) } : {}),
        remove: async (key: string) => {
          await Promise.resolve();
          session.delete(key);
        },
        set: async (items: Record<string, unknown>) => {
          await Promise.resolve();
          for (const [key, value] of Object.entries(items)) {
            session.set(key, value);
          }
        },
      },
    },
    tabs: {
      create: async ({ url }: { url: string }) => {
        await Promise.resolve();
        opened.push(url);
      },
    },
  } satisfies BackgroundApi;
  return { api, calls, opened, origins, scripts, session };
};
