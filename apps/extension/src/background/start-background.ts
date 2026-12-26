import { appSearch } from "../domain/app-address.ts";
import { type BannerSettingsApi, readHiddenBanners } from "../domain/hidden-banners.ts";
import { hostPattern, type JudgeAddress } from "../domain/judge-address.ts";
import { parseMessage } from "../domain/messages.ts";
import { type RegistrationApi, syncBannerScript } from "./banner-registration.ts";
import { clearIntent, type IntentStorage, readIntent } from "./connection-intent.ts";
import { type OpenTabsApi, updateOpenTabs } from "./open-tabs.ts";

type Event<Listener> = { readonly addListener: (listener: Listener) => void };
type Sender = { readonly id?: string; readonly tab?: object; readonly url?: string };

export type BackgroundApi = BannerSettingsApi &
  IntentStorage &
  OpenTabsApi &
  RegistrationApi & {
    readonly permissions: {
      readonly contains: (permissions: { origins: string[] }) => Promise<boolean>;
      readonly onAdded: Event<() => void>;
      readonly onRemoved: Event<() => void>;
    };
    readonly runtime: {
      readonly getURL: (path: string) => string;
      readonly id: string;
      readonly onInstalled: Event<() => void>;
      readonly onMessage: Event<(message: unknown, sender: Sender) => void>;
      readonly onStartup: Event<() => void>;
    };
    readonly storage: { readonly local: { readonly onChanged: Event<() => void> } };
    readonly tabs: { readonly create: (tab: { url: string }) => Promise<unknown> };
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

/**
Listeners are attached synchronously: the browser wakes the background for an event only if the
listener exists by the end of the first turn.
*/
export const startBackground = (api: BackgroundApi, onError: (error: unknown) => void): void => {
  const enqueue = createQueue(onError);
  const enqueueTabs = createQueue(onError);
  const openApp = async (address: JudgeAddress): Promise<void> => {
    await api.tabs.create({ url: `${api.runtime.getURL("/app.html")}${appSearch(address)}` });
  };
  const sync = (): void => {
    enqueue(async () => {
      const hidden = await readHiddenBanners(api);
      await syncBannerScript(api, hidden);
      // A tab that is still loading holds back its queue, so opening a contest has another one.
      enqueueTabs(async () => {
        await updateOpenTabs(api, hidden);
      });
    });
  };
  const finishConnection = (): void => {
    enqueue(async () => {
      const address = await readIntent(api);
      if (
        address === undefined ||
        !(await api.permissions.contains({ origins: [hostPattern(address.instance)] }))
      ) {
        return;
      }
      // Removing before opening keeps a repeated event from opening a second tab.
      await clearIntent(api);
      await openApp(address);
    });
  };

  api.runtime.onInstalled.addListener(sync);
  api.runtime.onStartup.addListener(sync);
  api.permissions.onAdded.addListener(() => {
    sync();
    finishConnection();
  });
  api.permissions.onRemoved.addListener(sync);
  api.storage.local.onChanged.addListener(sync);
  api.runtime.onMessage.addListener((message, sender) => {
    const parsed = sender.id === api.runtime.id ? parseMessage(message) : undefined;
    if (parsed?.type === "finish-connection" && sender.tab === undefined) {
      finishConnection();
    } else if (
      parsed?.type === "open-app" &&
      canOpen(parsed.address, sender, api.runtime.getURL("/"))
    ) {
      enqueue(async () => {
        await openApp(parsed.address);
      });
    }
  });
};
