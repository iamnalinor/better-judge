import type { ExtensionApi } from "@better-judge/transport-ext";

import { forgetAutoOpen } from "../domain/auto-open.ts";
import { forgetHiddenBanners } from "../domain/hidden-banners.ts";
import { hostPattern, isJudgeServer } from "../domain/judge-address.ts";
import { initializeLocale } from "../domain/locale.ts";
import { type Answer, isRecord, parseMessage } from "../domain/messages.ts";
import { forgetSavedAccounts } from "../domain/saved-accounts.ts";
import { cancelIntents, hasNewIntent, readIntents } from "../storage/connection-intent.ts";
import { accountRequest } from "./account-vault.ts";
import { createAnswer } from "./answer.ts";
import { createAppWrites } from "./app-writes.ts";
import {
  type BackgroundErrors,
  createBackgroundErrors,
  hasRecordedFailure,
  reply,
} from "./background-errors.ts";
import { type ConnectionApi, createConnections } from "./connections.ts";
import {
  hasAccess,
  isBroadPattern,
  revokeTabs,
  updateOpenTabs,
  watchLanguage,
} from "./open-tabs.ts";
import { type RegistrationApi, syncPageScript } from "./page-scripts.ts";
import {
  applyBackgroundSetting,
  doesGrantCover,
  lockLocalStorage,
  openWelcomeOnInstall,
  readPageSettings,
  recordBroadGrant,
  syncAccessMode,
  syncKnownOrigins,
} from "./page-settings.ts";
import { hasRelayedPassword } from "./password-offer.ts";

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
      readonly remove: (permissions: { origins: string[] }) => Promise<boolean>;
      readonly onAdded: Event<(added: { origins?: string[] | undefined }) => void>;
      readonly onRemoved: Event<(removed: { origins?: string[] | undefined }) => void>;
    };
    readonly runtime: {
      readonly getURL: (path: string) => string;
      readonly id: string;
      readonly sendMessage: (message: unknown) => Promise<unknown>;
      readonly onInstalled: Event<(details?: { readonly reason?: string }) => void>;
      readonly onMessage: Event<
        (message: unknown, sender: Sender, respond: (answer: Answer) => void) => boolean
      >;
      readonly onStartup: Event<() => void>;
    };
    readonly tabs: ConnectionApi["tabs"] & {
      readonly create?: (options: { readonly url: string }) => Promise<unknown>;
      readonly onRemoved?: Event<(tabId: number) => void>;
    };
    readonly storage: {
      readonly local: {
        readonly get: (key: null | string) => Promise<Readonly<Record<string, unknown>>>;
        readonly onChanged: Event<
          (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>) => void
        >;
        readonly remove: (keys: string | string[]) => Promise<void>;
        readonly set: (items: Readonly<Record<string, unknown>>) => Promise<void>;
        readonly setAccessLevel?: (options: {
          readonly accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" | "TRUSTED_CONTEXTS";
        }) => Promise<void>;
      };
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

const resumeApprovedIntents = async (
  api: BackgroundApi,
  finish: ReturnType<typeof createConnections>,
  unattended: (operation: Promise<void>) => Promise<void>,
): Promise<void> => {
  const { waiting, approved } = await readIntents(api);
  for (const { key } of waiting) {
    if (approved.has(key)) {
      void unattended(finish(key));
    }
  }
};

const bindEvents = (
  api: BackgroundApi,
  enqueue: Enqueue,
  {
    finish,
    report,
  }: { finish: ReturnType<typeof createConnections>; report: (error: unknown) => void },
): void => {
  const knownOrigins = new Set<string>();
  const unattended = async (operation: Promise<void>): Promise<void> => {
    try {
      await operation;
    } catch (error) {
      report(error);
    }
  };
  const sync = (shouldInject = true, addedOrigins?: readonly string[]): void => {
    void unattended(
      enqueue(async () => {
        if (addedOrigins !== undefined && addedOrigins.length > 0) {
          await recordBroadGrant(api, addedOrigins, knownOrigins);
        }
        const isAllowed = async (pattern: string) => await hasAccess(api, pattern);
        await unattended(forgetSavedAccounts(api, isAllowed));
        await syncAccessMode(api);
        await syncPageScript(api);
        await syncKnownOrigins(api, knownOrigins);
        if (shouldInject) {
          void unattended(updateOpenTabs(api));
        }
        await forgetAutoOpen(api, isAllowed);
        await forgetHiddenBanners(api, isAllowed);
      }),
    );
  };
  void unattended(lockLocalStorage(api));
  watchLanguage(api, unattended);
  void unattended(
    enqueue(async () => {
      await syncKnownOrigins(api, knownOrigins);
    }),
  );
  void unattended(resumeApprovedIntents(api, finish, unattended));
  api.runtime.onInstalled.addListener((details) => {
    openWelcomeOnInstall(api, details, unattended);
    sync();
  });
  api.runtime.onStartup.addListener(() => {
    sync();
  });
  api.permissions.onAdded.addListener((added) => {
    sync(true, added.origins);
    void unattended(
      finish(({ address }) => doesGrantCover(added.origins, hostPattern(address.instance))),
    );
  });
  api.storage.session.onChanged.addListener((changes) => {
    if (hasNewIntent(changes)) {
      void unattended(finish(({ key }) => Object.hasOwn(changes, key)));
    }
  });
  api.permissions.onRemoved.addListener(({ origins = [] }) => {
    const hasBroad = origins.some((pattern) => isBroadPattern(pattern));
    void unattended(
      cancelIntents(api, async ({ address }) => {
        const pattern = hostPattern(address.instance);
        return origins.includes(pattern) || (hasBroad && !(await hasAccess(api, pattern)));
      }),
    );
    if (origins.length > 0) {
      void unattended(revokeTabs(api));
    }
    sync(false);
  });
};

const TRUSTED_PAGES: Readonly<Record<string, readonly string[]>> = {
  "access-mode": ["/options.html", "/welcome.html"],
  "interface-language": ["/popup.html", "/options.html", "/welcome.html", "/app.html"],
  setting: ["/popup.html", "/options.html"],
};

const isSenderAllowed = (
  api: BackgroundApi,
  type: string,
  { url = "", frameId = 0 }: Sender,
): boolean => {
  if (type === "has-access") {
    return true;
  }
  const { pathname } = new URL(url);
  if (type === "finish-connection" || type === "flush-app") {
    return url === api.runtime.getURL("/popup.html") && frameId === 0;
  }
  const allowedPages = TRUSTED_PAGES[type];
  return allowedPages === undefined
    ? (!["take-login", "embed", "update-rules"].includes(type) || frameId > 0) &&
        pathname === "/app.html"
    : allowedPages.includes(pathname);
};

const bindMessages = (
  api: BackgroundApi,
  answer: ReturnType<typeof createAnswer>,
  errors: BackgroundErrors,
): void => {
  type Respond = (answer: Answer) => void;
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
    if (isRecord(message) && message["type"] === "offer-password") {
      void reply(respond, "offer-password", hasRelayedPassword(api, sender, message));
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
    if (message === "page-settings" && sender.frameId === 0) {
      void reply(respond, message, readPageSettings(api, sender.url));
      return true;
    }
    return hasHandled(message, sender, respond);
  });
};

/** Attach listeners synchronously so the browser can wake the background for any event. */
export const startBackground = (api: BackgroundApi) => {
  const enqueue = createQueue();
  const errors = createBackgroundErrors(api);
  const { report } = errors;
  api.tabs.onRemoved?.addListener((tabId) => {
    errors.forgetTab(tabId);
  });
  const finish = createConnections(api, errors.reportTab);
  bindEvents(api, enqueue, { finish, report });
  const answer = createAnswer(api, {
    account: async (message, url) => {
      let result: Answer = false;
      await enqueue(async () => {
        result = await accountRequest(api, message, url);
      });
      return result;
    },
    write: createAppWrites(api.storage.local, errors.reportWrite),
    finishConnection: finish,
    takeLogin: async (tabId, request) => {
      try {
        return await api.tabs.sendMessage(tabId, request, { frameId: 0 });
      } catch {
        // The document may have gone away. Never include a form reply in diagnostics.
        return false;
      }
    },
    changeSetting: (change) => enqueue(() => applyBackgroundSetting(api, change, report)),
  });
  bindMessages(api, answer, errors);
  return { initializeLocale: () => enqueue(() => initializeLocale(api)), report };
};
