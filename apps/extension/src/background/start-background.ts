import { type ExtensionApi, safeDiagnostic } from "@better-judge/transport-ext";

import { forgetAutoOpen, setAutoOpen, startAutoOpen } from "../domain/auto-open.ts";
import { diagnostic } from "../domain/diagnostic.ts";
import { forgetHiddenBanners, setBannerHidden } from "../domain/hidden-banners.ts";
import { hostPattern, isJudgeServer } from "../domain/judge-address.ts";
import { type Answer, isRecord, parseMessage } from "../domain/messages.ts";
import { hasNewIntent, readIntents } from "../storage/connection-intent.ts";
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
      readonly onAdded: Event<(added: { origins?: string[] | undefined }) => void>;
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
  {
    finish,
    report,
  }: { finish: ReturnType<typeof createConnections>; report: (error: unknown) => void },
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
  const resume = async (): Promise<void> => {
    const { waiting, approved } = await readIntents(api);
    for (const { key } of waiting) {
      if (approved.has(key)) {
        void unattended(finish(key));
      }
    }
  };
  void unattended(resume());
  api.runtime.onInstalled.addListener(() => {
    sync();
  });
  api.runtime.onStartup.addListener(() => {
    sync();
  });
  api.permissions.onAdded.addListener((added) => {
    sync();
    void unattended(
      finish(({ address }) => added.origins?.includes(hostPattern(address.instance)) === true),
    );
  });
  api.storage.session.onChanged.addListener((changes) => {
    if (hasNewIntent(changes)) {
      void unattended(finish(({ key }) => Object.hasOwn(changes, key)));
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

const isSenderAllowed = (
  api: BackgroundApi,
  type: string,
  { url = "", frameId = 0 }: Sender,
): boolean => {
  const popup = api.runtime.getURL("/popup.html");
  if (["finish-connection", "flush-app"].includes(type)) {
    return url === popup && frameId === 0;
  }
  if (type === "setting") {
    return url === popup || url === api.runtime.getURL("/options.html");
  }
  if (type === "has-access") {
    return true;
  }
  const requiresFrame = ["take-login", "embed", "update-rules"].includes(type);
  return (!requiresFrame || frameId > 0) && new URL(url).pathname === "/app.html";
};

const createErrors = (api: BackgroundApi) => {
  let pending: string | undefined;
  const errors = new Map<number, string>();
  return {
    report: (error: unknown) => {
      pending = safeDiagnostic(error);
    },
    reportTab: (tabId: number, error: unknown) => {
      errors.set(tabId, safeDiagnostic(error));
    },
    take: async (): Promise<Answer> => {
      if (pending !== undefined) {
        const error = pending;
        pending = undefined;
        return { error };
      }
      const [tab] = await api.tabs.query({ active: true, lastFocusedWindow: true });
      const id = tab?.id;
      if (id === undefined) {
        return true;
      }
      const error = errors.get(id);
      errors.delete(id);
      return error === undefined ? true : { error };
    },
  };
};

type Errors = ReturnType<typeof createErrors>;
type Respond = (answer: Answer) => void;

const reply = async (
  respond: Respond,
  operation: string,
  result: Promise<Answer>,
): Promise<void> => {
  try {
    respond(await result);
  } catch (error) {
    respond({ error: diagnostic(operation, error) });
  }
};

const hasRecordedFailure = (errors: Errors, sender: Sender, message: unknown): boolean => {
  if (
    isRecord(message) &&
    message["type"] === "startup-error" &&
    sender.tab?.id !== undefined &&
    typeof message["error"] === "string"
  ) {
    errors.reportTab(sender.tab.id, message["error"]);
    return true;
  }
  return false;
};

const bindMessages = (
  api: BackgroundApi,
  answer: ReturnType<typeof createAnswer>,
  errors: Errors,
): void => {
  const extensionUrl = api.runtime.getURL("/");
  const popup = api.runtime.getURL("/popup.html");
  const hasPageAccess = async ({ url = "" }: Sender) => {
    const site = URL.parse(url);
    return site !== null && isJudgeServer(site) && (await hasAccess(api, hostPattern(site)));
  };
  const hasHandled = (message: unknown, sender: Sender, respond: Respond): boolean => {
    if (sender.url?.startsWith(extensionUrl) !== true) {
      return false;
    }
    if (message === "take-background-error" && sender.url === popup) {
      void reply(respond, "tabs.query", errors.take());
      return true;
    }
    const parsed = parseMessage(message);
    if (parsed === undefined || !isSenderAllowed(api, parsed.type, sender)) {
      return false;
    }
    void reply(respond, parsed.type, answer(parsed, sender));
    return true;
  };
  api.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== api.runtime.id) {
      return false;
    }
    if (hasRecordedFailure(errors, sender, message)) {
      respond(true);
      return false;
    }
    if (message === "check-page-access" && sender.frameId === 0) {
      void reply(respond, message, hasPageAccess(sender));
      return true;
    }
    return hasHandled(message, sender, respond);
  });
};

/** Attach listeners synchronously so the browser can wake the background for any event. */
export const startBackground = (api: BackgroundApi): ((error: unknown) => void) => {
  const enqueue = createQueue();
  const errors = createErrors(api);
  const { report } = errors;
  const finish = createConnections(api, errors.reportTab);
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
  bindMessages(api, answer, errors);
  return report;
};
