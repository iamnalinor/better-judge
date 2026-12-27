import { type ExtensionApi, safeDiagnostic } from "@better-judge/transport-ext";

import { forgetAutoOpen, setAutoOpen, startAutoOpen } from "../domain/auto-open.ts";
import { diagnostic } from "../domain/diagnostic.ts";
import { forgetHiddenBanners, setBannerHidden } from "../domain/hidden-banners.ts";
import { type Answer, parseMessage, TAKE_LOGIN_MESSAGE } from "../domain/messages.ts";
import { hasNewIntent } from "../storage/connection-intent.ts";
import { createAnswer } from "./answer.ts";
import { type ConnectionApi, createConnections, replaceInTab } from "./connections.ts";
import { hasAccess, revokeTabs, updateOpenTabs } from "./open-tabs.ts";
import { type RegistrationApi, syncPageScript } from "./page-scripts.ts";

type Event<Listener> = { readonly addListener: (listener: Listener) => void };
type Sender = {
  readonly id?: string;
  readonly tab?: { readonly id?: number | undefined; readonly url?: string | undefined };
  readonly url?: string;
};

export type BackgroundApi = ConnectionApi &
  RegistrationApi &
  Pick<ExtensionApi, "declarativeNetRequest"> & {
    readonly permissions: {
      readonly onAdded: Event<() => void>;
      readonly onRemoved: Event<(removed: { origins?: string[] | undefined }) => void>;
    };
    readonly runtime: {
      readonly getURL: (path: string) => string;
      readonly id: string;
      readonly onInstalled: Event<() => void>;
      readonly onMessage: Event<
        (message: unknown, sender: Sender, respond: (answer: Answer) => void) => boolean
      >;
      readonly onStartup: Event<() => void>;
    };
    readonly storage: {
      readonly session: {
        readonly onChanged: Event<(changes: Record<string, { newValue?: unknown }>) => void>;
      };
    };
  };

const createQueue = () => {
  let tail: Promise<void> = Promise.resolve();
  return async (task: () => Promise<void>): Promise<void> => {
    const previous = tail;
    const next = Promise.withResolvers<undefined>();
    tail = next.promise;
    await previous;
    try {
      await task();
    } finally {
      next.resolve(undefined);
    }
  };
};

type Enqueue = ReturnType<typeof createQueue>;

const bindEvents = (
  api: BackgroundApi,
  enqueue: Enqueue,
  { finish, report }: { finish: () => Promise<void>; report: (error: unknown) => void },
): void => {
  const unattended = async (operation: Promise<void>): Promise<void> => {
    try {
      await operation;
    } catch (error) {
      report(error);
    }
  };
  const sync = (shouldInject = true): void => {
    void unattended(
      enqueue(async () => {
        const isAllowed = async (pattern: string) => await hasAccess(api, pattern);
        await syncPageScript(api);
        if (shouldInject) {
          void unattended(updateOpenTabs(api));
        }
        await forgetAutoOpen(api, isAllowed);
        await forgetHiddenBanners(api, isAllowed);
      }),
    );
  };
  api.runtime.onInstalled.addListener(() => {
    sync();
  });
  api.runtime.onStartup.addListener(() => {
    sync();
  });
  api.permissions.onAdded.addListener(() => {
    sync();
    void unattended(finish());
  });
  api.storage.session.onChanged.addListener((changes) => {
    if (hasNewIntent(changes)) {
      void unattended(finish());
    }
  });
  api.permissions.onRemoved.addListener(({ origins = [] }) => {
    // Never block removal on tab loads, settings or a connection in progress.
    for (const pattern of origins) {
      void unattended(revokeTabs(api, pattern));
    }
    sync(false);
  });
};

const bindMessages = (
  api: BackgroundApi,
  answer: ReturnType<typeof createAnswer>,
  takeError: () => Answer,
): void => {
  const extensionUrl = api.runtime.getURL("/");
  const popup = api.runtime.getURL("/popup.html");
  api.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== api.runtime.id || sender.url?.startsWith(extensionUrl) !== true) {
      return false;
    }
    if (message === "take-background-error" && sender.url === popup) {
      respond(takeError());
      return false;
    }
    const parsed = parseMessage(message);
    if (
      parsed === undefined ||
      (parsed.type === "first-sign-in" && new URL(sender.url).pathname !== "/app.html") ||
      (parsed.type === "setting" &&
        sender.url !== popup &&
        sender.url !== api.runtime.getURL("/options.html"))
    ) {
      return false;
    }
    const reply = async (): Promise<void> => {
      try {
        respond(await answer(parsed, sender));
      } catch (error) {
        respond({ error: diagnostic(parsed.type, error) });
      }
    };
    void reply();
    return true;
  });
};

/** Attach listeners synchronously so the browser can wake the background for any event. */
export const startBackground = (api: BackgroundApi): ((error: unknown) => void) => {
  let pending: string | undefined;
  const report = (error: unknown): void => {
    pending = safeDiagnostic(error);
  };
  const enqueue = createQueue();
  const processConnections = createConnections(api, report);
  const finish = async (requestId?: string) => {
    await enqueue(async () => {
      await processConnections(requestId);
    });
  };
  bindEvents(api, enqueue, { finish, report });
  const hasAnswered = createAnswer(api, {
    finishConnection: finish,
    takeLogin: async (tabId) =>
      await api.tabs.sendMessage(tabId, TAKE_LOGIN_MESSAGE, { frameId: 0 }),
    replaceInTab: async (message) => {
      await replaceInTab(api, message);
    },
    changeSetting: async (change) => {
      const { pattern } = change;
      await enqueue(async () => {
        const { origins = [] } = await api.permissions.getAll();
        if (!origins.includes(pattern)) {
          throw new Error(`permissions.contains(${pattern}): false`);
        }
        if (change.type === "first-sign-in") {
          await startAutoOpen(api, pattern);
        } else if (change.key === "banner") {
          await setBannerHidden(api, pattern, !change.isOn);
        } else {
          await setAutoOpen(api, pattern, change.isOn);
        }
      });
    },
  });
  bindMessages(api, hasAnswered, () => {
    const error = pending;
    pending = undefined;
    return error === undefined ? true : { error };
  });
  return report;
};
