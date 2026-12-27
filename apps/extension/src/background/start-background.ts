import { type ExtensionApi, safeDiagnostic } from "@better-judge/transport-ext";

import { forgetAutoOpen, setAutoOpen, startAutoOpen } from "../domain/auto-open.ts";
import { hostPattern, isJudgeServer } from "../domain/judge-address.ts";
import { diagnostic } from "../domain/diagnostic.ts";
import { forgetHiddenBanners, setBannerHidden } from "../domain/hidden-banners.ts";
import { type Answer, isRecord, parseMessage } from "../domain/messages.ts";
import { hasNewIntent } from "../storage/connection-intent.ts";
import { createAnswer } from "./answer.ts";
import { createAppWrites } from "./app-writes.ts";
import { type ConnectionApi, createConnections } from "./connections.ts";
import { hasAccess, revokeTabs, updateOpenTabs } from "./open-tabs.ts";
import { type RegistrationApi, syncPageScript } from "./page-scripts.ts";

type Event<Listener> = { readonly addListener: (listener: Listener) => void };
type Sender = {
  readonly id?: string;
  readonly frameId?: number;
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
      readonly local: { readonly remove: (key: string) => Promise<void> };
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

  const isSenderAllowed = (api:BackgroundApi,type: string, url: string, frameId = 0): boolean => {
    const popup = api.runtime.getURL("/popup.html");
    const isApp = new URL(url).pathname === "/app.html";
    switch (type) {
      case "app-write":
      case "first-sign-in": {
        return isApp;
      }
      case "embed":
      case "update-rules":
      case "take-login": {
        return frameId > 0 && isApp;
      }
      case "finish-connection": { return url === popup && frameId === 0; }
      case "setting": {
        return url === popup || url === api.runtime.getURL("/options.html");
      }
      default: {
        return true;
      }
    }
  };

const createTabErrors = (api:BackgroundApi) => {
  const errors = new Map<number,string>();
  return {
    report: (tabId:number,error:unknown) => {
      errors.set(tabId,safeDiagnostic(error));
    },
    take: async ():Promise<Answer> => {
      const [tab] = await api.tabs.query({active:true,lastFocusedWindow:true});
      const id = tab?.id;
      if (id === undefined) {
        return true;
      }
      const error = errors.get(id);
      errors.delete(id);
      return error === undefined ? true : {error};
    },
  };
};

const bindMessages = (
  api: BackgroundApi,
  answer: ReturnType<typeof createAnswer>,
  tabErrors:ReturnType<typeof createTabErrors>, takeError: () => Answer,
): void => {
  const extensionUrl = api.runtime.getURL("/");
  const popup = api.runtime.getURL("/popup.html");
  api.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== api.runtime.id) {
      return false;
    }
    if (isRecord(message) && message["type"] === "startup-error" && sender.tab?.id !== undefined && typeof message["error"] === "string") {
      tabErrors.report(sender.tab.id,message["error"]);
      respond(true);
      return false;
    }
    if (message === "check-page-access" && sender.frameId === 0) {
      const url = URL.parse(sender.url ?? "");
      if (url === null || !isJudgeServer(url)) {
        return false;
      }
      void hasAccess(api, hostPattern(url)).then(respond, () => { respond(false); });
      return true;
    }
    if (sender.url?.startsWith(extensionUrl) !== true) {
      return false;
    }
    if (message === "take-background-error" && sender.url === popup) {
      const error = takeError();
      if (error !== true) {
        respond(error);
        return false;
      }
      void tabErrors.take().then(respond, (reason:unknown) => {
        respond({error:diagnostic("tabs.query",reason)});
      });
      return true;
    }
    const parsed = parseMessage(message);
    if (parsed === undefined || !isSenderAllowed(api,parsed.type, sender.url ?? "", sender.frameId)) {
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
  const tabErrors = createTabErrors(api);
  const finish = createConnections(api,tabErrors.report);
  void finish().catch(report);
  bindEvents(api, enqueue, { finish, report });
  const answer = createAnswer(api, {
    write: createAppWrites(api.storage.local, report),
    finishConnection: finish,
    takeLogin: async (tabId, request) => {
      try {
        return await api.tabs.sendMessage(tabId, request, { frameId: 0 });
      } catch {
        // The document may have gone away. Never include a form reply in diagnostics.
        return false;
      }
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
  bindMessages(api, answer, tabErrors, () => {
    const error = pending;
    pending = undefined;
    return error === undefined ? true : { error };
  });
  return report;
};
