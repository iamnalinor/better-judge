import { safeDiagnostic } from "@better-judge/transport-ext";

import type { SettingsStorage } from "../domain/settings-storage.ts";

import { AUTO_OPEN_KEY, forgetAutoOpen, readAutoOpen, setAutoOpen } from "../domain/auto-open.ts";
import { appSearch } from "../domain/app-address.ts";
import {
  BANNERS_KEY,
  forgetHiddenBanners,
  readHiddenBanners,
  setBannerHidden,
} from "../domain/hidden-banners.ts";
import { hostPattern, type JudgeAddress } from "../domain/judge-address.ts";
import { type BannerSetting, parseMessage } from "../domain/messages.ts";
import { type ActiveTabApi, detectContest } from "../popup/active-contest.ts";
import {
  hasNewIntent,
  type Intent,
  type IntentStorage,
  readIntents,
} from "../storage/connection-intent.ts";
import { type RegistrationApi, syncAutoOpenScript, syncBannerScript } from "./page-scripts.ts";
import { type OpenTabsApi, updateOpenTabs } from "./open-tabs.ts";

type Event<Listener> = { readonly addListener: (listener: Listener) => void };
type Sender = { readonly id?: string; readonly tab?: {id?:number | undefined}; readonly url?: string };
type Answer = true | { readonly error: string };

export type BackgroundApi = SettingsStorage &
  IntentStorage &
  OpenTabsApi &
  Pick<ActiveTabApi, "scripting"> &
  RegistrationApi & {
    readonly permissions: {
      readonly contains: (permissions: { origins: string[] }) => Promise<boolean>;
      readonly onAdded: Event<() => void>;
      readonly onRemoved: Event<(changes: { origins?: string[] | undefined }) => void>;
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
      readonly local: { readonly onChanged: Event<(changes: object) => void> };
      readonly session: {
        readonly onChanged: Event<(changes: Record<string, { newValue?: unknown }>) => void>;
      };
    };
    readonly tabs: {
      readonly update: (id:number,tab:{url:string})=>Promise<unknown>;
      readonly create: (tab: { url: string }) => Promise<unknown>;
      readonly query: (query: object) => Promise<readonly { readonly id?: number | undefined }[]>;
      readonly sendMessage: (id: number, message: object) => Promise<unknown>;
      readonly get: (id: number) => Promise<{ readonly url?: string | undefined }>;
    };
  };

/** A judge page may open only its own server; extension pages may open any. */
const canOpen = ({ instance }: JudgeAddress, sender: Sender, extensionUrl: string): boolean =>
  sender.url !== undefined &&
  (sender.url.startsWith(extensionUrl) || URL.parse(sender.url)?.origin === instance.origin);

/** Runs tasks one after another, so two events cannot read the same state and act twice. */
const createQueue = (onError: (error: unknown) => void) => {
  let tail: Promise<void> = Promise.resolve();
  return (task: () => Promise<void>): void => {
    const previous = tail;
    tail = (async () => {
      await previous;
      try {
        await task();
      } catch (error) {
        onError(error);
      }
    })();
  };
};

const openApp = async (api: BackgroundApi, address: JudgeAddress): Promise<void> => {
  await api.tabs.create({ url: `${api.runtime.getURL("/app.html")}${appSearch(address)}` });
};

/** A changed or closed tab no longer authorizes opening the old contest. */
const isStillShown = async (api: BackgroundApi, { address, tabId }: Intent): Promise<boolean> => {
  const { url = "" } = await api.tabs.get(tabId);
  if (URL.parse(url)?.origin !== address.instance.origin) {
    return false;
  }
  const current = await detectContest(api, tabId);
  return current !== undefined && appSearch(current) === appSearch(address);
};

/** Opens each contest that now has access, at most one per tab. */
const finishConnections = async (
  api: BackgroundApi,
  onError: (error: unknown) => void,
): Promise<void> => {
  const opened = new Set<number>();
  const intents = await readIntents(api);
  for (const { key, address, tabId } of intents) {
    try {
      const origins = [hostPattern(address.instance)];
      if (!(await api.permissions.contains({ origins }))) {
        continue;
      }
      await api.storage.session.remove(key);
      if (!opened.has(tabId) && (await isStillShown(api, { address, tabId }))) {
        await setAutoOpen(api, hostPattern(address.instance), true);
        await openApp(api, address);
        opened.add(tabId);
      }
    } catch (error) {
      onError(error);
    }
  }
};

const removeBanners = async (
  api: BackgroundApi,
  origins: readonly string[],
  onError: (error: unknown) => void,
): Promise<void> => {
  try {
    // After revocation even the URL may be hidden. Only an existing script can undo its work.
    const tabs = await api.tabs.query({});
    await Promise.allSettled(
      tabs.map(async ({ id }) => {
        if (id !== undefined) {
          await api.tabs.sendMessage(id, { type: "remove-banner", origins });
        }
      }),
    );
  } catch (error) {
    onError(error);
  }
};

type Enqueue = ReturnType<typeof createQueue>;

const bindEvents = (
  api: BackgroundApi,
  enqueue: Enqueue,
  onError: (error: unknown) => void,
): void => {
  const enqueueTabs = createQueue(onError);
  const sync = (): void => {
    enqueue(async () => {
      await forgetHiddenBanners(
        api,
        async (pattern) => await api.permissions.contains({ origins: [pattern] }),
      );
      await forgetAutoOpen(api, async pattern => await api.permissions.contains({ origins: [pattern] }));
      await syncAutoOpenScript(api, await readAutoOpen(api));
      const hidden = await readHiddenBanners(api);
      await syncBannerScript(api, hidden);
      // A tab that is still loading holds back its queue, so opening a contest has another one.
      enqueueTabs(async () => {
        await updateOpenTabs(api, hidden);
      });
    });
  };
  const finish = (): void => {
    enqueue(async () => {
      await finishConnections(api, onError);
    });
  };
  api.storage.local.onChanged.addListener((changes) => {
    if (Object.hasOwn(changes, BANNERS_KEY) || Object.hasOwn(changes, AUTO_OPEN_KEY)) {
      sync();
    }
  });
  api.runtime.onInstalled.addListener(sync);
  api.runtime.onStartup.addListener(sync);
  api.permissions.onAdded.addListener(() => {
    sync();
    finish();
  });
  // A grant can precede the write. Neither order requires the popup to stay open.
  api.storage.session.onChanged.addListener((changes) => {
    if (hasNewIntent(changes)) {
      finish();
    }
  });
  api.permissions.onRemoved.addListener(({ origins = [] }) => {
    sync();
    if (origins.length > 0) {
      // Message already-injected scripts without waiting for tab loads or storage.
      void removeBanners(api, origins, onError);
    }
  });
};

const changeSetting = async (
  api: BackgroundApi,
  { key, pattern, isOn }: BannerSetting,
): Promise<void> => {
  const { origins = [] } = await api.permissions.getAll();
  if (!origins.includes(pattern)) {
    throw new Error(`permissions.contains(${pattern}): false`);
  }
  if (key === "auto-open") { await setAutoOpen(api, pattern,isOn); } else { await setBannerHidden(api, pattern, !isOn); }
};

/** Attach listeners synchronously so the browser can wake the background for any event. */
export const startBackground = (api: BackgroundApi): ((error: unknown) => void) => {
  // Keep the last unattended failure in memory for the popup, never in logs or on disk.
  let pending: string | undefined;
  const onError = (error: unknown): void => {
    pending = safeDiagnostic(error);
  };
  const enqueue = createQueue(onError);
  bindEvents(api, enqueue, onError);
  api.runtime.onMessage.addListener((message, sender, respond) => {
    if (
      message === "take-background-error" &&
      sender.id === api.runtime.id &&
      sender.url === api.runtime.getURL("/popup.html")
    ) {
      respond(pending === undefined ? true : { error: pending });
      pending = undefined;
      return false;
    }
    const parsed = sender.id === api.runtime.id ? parseMessage(message) : undefined;
    if (parsed === undefined) {
      return false;
    }
    const isAllowed =
      parsed.type === "setting"
        ? sender.url === api.runtime.getURL("/options.html") || sender.url === api.runtime.getURL("/popup.html")
        : canOpen(parsed.address, sender, api.runtime.getURL("/"));
    if (!isAllowed) {
      return false;
    }
    const reply = async (): Promise<void> => {
      try {
        if (parsed.type === "setting") {
          await changeSetting(api, parsed);
        } else if (parsed.type === "auto-open" && sender.tab?.id !== undefined) {
          await api.tabs.update(sender.tab.id, { url: api.runtime.getURL("/app.html")+appSearch(parsed.address) });
        } else {
          await openApp(api, parsed.address);
        }
        respond(true);
      } catch (error) {
        if (parsed.type === "open-app" && sender.url !== api.runtime.getURL("/popup.html")) {
          onError(error);
        }
        respond({ error: safeDiagnostic(error) });
      }
    };
    if (parsed.type === "setting") {
      enqueue(reply);
    } else {
      void reply();
    }
    return true;
  });
  return onError;
};
