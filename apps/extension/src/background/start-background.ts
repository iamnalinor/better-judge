import { type ExtensionApi, safeDiagnostic } from "@better-judge/transport-ext";

import { forgetAutoOpen, setAutoOpen } from "../domain/auto-open.ts";
import { diagnostic } from "../domain/diagnostic.ts";
import { forgetHiddenBanners, setBannerHidden } from "../domain/hidden-banners.ts";
import { type Answer, parseMessage } from "../domain/messages.ts";
import { hasNewIntent } from "../storage/connection-intent.ts";
import { createAnswer } from "./answer.ts";
import { type ConnectionApi, createConnections, replaceInTab } from "./connections.ts";
import { hasAccess, revokeTabs, updateOpenTabs } from "./open-tabs.ts";
import { type RegistrationApi, syncPageScript } from "./page-scripts.ts";

type Event<Listener> = { readonly addListener: (listener: Listener) => void };
type Sender = {
  readonly id?: string;
  readonly tab?: { readonly url?: string | undefined };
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
  let tail = Promise.resolve();
  return (task: () => Promise<void>): Promise<void> => {
    const run = tail.then(task);
    // Each caller handles its own result. A failure must not block later work.
    tail = run.catch(() => undefined);
    return run;
  };
};

type Enqueue = ReturnType<typeof createQueue>;

const bindEvents = (
  api: BackgroundApi,
  enqueue: Enqueue,
  finish: () => Promise<void>,
  report: (error: unknown) => void,
): void => {
  const sync = (inject = true): void => {
    void enqueue(async () => {
      const allowed = async (pattern: string) => await hasAccess(api, pattern);
      await syncPageScript(api);
      if (inject) {
        void updateOpenTabs(api).catch(report);
      }
      await forgetAutoOpen(api, allowed);
      await forgetHiddenBanners(api, allowed);
    }).catch(report);
  };
  api.runtime.onInstalled.addListener(() => { sync(); });
  api.runtime.onStartup.addListener(() => { sync(); });
  api.permissions.onAdded.addListener(() => {
    sync();
    void finish().catch(report);
  });
  api.storage.session.onChanged.addListener((changes) => {
    if (hasNewIntent(changes)) {
      void finish().catch(report);
    }
  });
  api.permissions.onRemoved.addListener(({ origins = [] }) => {
    // Never block removal on tab loads, settings or a connection in progress.
    for (const pattern of origins) {
      void revokeTabs(api, pattern).catch(report);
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
    if (sender.id !== api.runtime.id || !sender.url?.startsWith(extensionUrl)) {
      return false;
    }
    if (message === "take-background-error" && sender.url === popup) {
      respond(takeError());
      return false;
    }
    const parsed = parseMessage(message);
    if (parsed === undefined ||
      (parsed.type === "setting" && sender.url !== popup && sender.url !== api.runtime.getURL("/options.html"))) {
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
  const finish = async (requestId?: string) => await enqueue(async () => await processConnections(requestId));
  bindEvents(api, enqueue, finish, report);
  const answer = createAnswer(api, {
    finishConnection: finish,
    replaceInTab: async (message) => await replaceInTab(api, message),
    changeSetting: async ({ key, isOn, pattern }) => {
      await enqueue(async () => {
        const { origins = [] } = await api.permissions.getAll();
        if (!origins.includes(pattern)) {
          throw new Error(`permissions.contains(${pattern}): false`);
        }
        if (key === "banner") {
          await setBannerHidden(api, pattern, !isOn);
        } else {
          await setAutoOpen(api, pattern, isOn);
        }
      });
    },
  });
  bindMessages(api, answer, () => {
    const error = pending;
    pending = undefined;
    return error === undefined ? true : { error };
  });
  return report;
};
