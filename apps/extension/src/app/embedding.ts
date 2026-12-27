import type { createHashRouter } from "react-router";

import { browser } from "@wxt-dev/browser";

import type { Credentials } from "@better-judge/contract";
import type { TransportApi } from "@better-judge/transport-ext";

import type { JudgeAddress } from "../domain/judge-address.ts";

import { backgroundReply } from "../background-reply.ts";
import { appSearch } from "../domain/app-address.ts";
import { visibleRoute } from "../domain/app-route.ts";
import { askBackground, hasConfirmed } from "../domain/ask-background.ts";
import { reportFailure } from "../domain/diagnostic.ts";
import { parseFilledLogin } from "../domain/filled-login.ts";
import { type AppMessage, parsePageMessage } from "../domain/frame-messages.ts";

/** Whether another page shows this one. Usually it is the page of the judge. */
export const isEmbedded = globalThis.parent !== globalThis.self;

/**
Any page can put `app.html` into a frame, so the app starts only right inside a tab of the judge it
was opened for. Elsewhere the page around it could steal clicks and passwords.
*/
export const isFrameAllowed = async (address: JudgeAddress): Promise<boolean> =>
  window.parent === window.top &&
  (await hasConfirmed({ type: "embed", search: appSearch(address) }));

/** The site can observe this id but cannot choose the id sent by an app to the background. */
const identifyFrame = async (origin: string): Promise<string> => {
  const nonce = crypto.randomUUID();
  await new Promise<void>((resolve) => {
    const confirmed = (event: MessageEvent): void => {
      if (event.origin !== origin || event.source !== window.parent || event.data !== nonce) {
        return;
      }
      window.removeEventListener("message", confirmed);
      resolve();
    };
    window.addEventListener("message", confirmed);
    window.parent.postMessage({ type: "better-judge:identify", nonce }, origin);
  });
  return nonce;
};

export const takeFilledLogin = async (address: JudgeAddress): Promise<Credentials | undefined> => {
  try {
    const reply: unknown = await browser.runtime.sendMessage({
      type: "take-login",
      nonce: await identifyFrame(address.instance.origin),
      search: appSearch(address),
    });
    return parseFilledLogin(backgroundReply(reply));
  } catch {
    return undefined;
  }
};

/** In a frame, let the background build the rules for the given origin with its own extension URL. */
export const extensionApi: TransportApi = isEmbedded
  ? {
      permissions: {
        contains: async ({ origins }) => await hasConfirmed({ type: "has-access", origins }),
      },
      installConnectionRules: async (origin) => {
        await askBackground({ type: "update-rules", origin });
      },
    }
  : browser;

const createSend =
  (origin: string) =>
  (message: AppMessage): void => {
    window.parent.postMessage(message, origin);
  };

const readIcon = async (): Promise<string> => {
  const response = await fetch("/favicon.svg");
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return `data:image/svg+xml,${encodeURIComponent(await response.text())}`;
};

/**
Connects the frame to the page of the judge around it. The history of the tab belongs to that page:
entries made inside a frame do not survive a reload. So the app adds none, reports its route, and
follows «Back» and «Forward» of the tab.
*/
export const connectToPage = (address: JudgeAddress): void => {
  const { instance } = address;
  window.addEventListener("pageshow", ({ persisted }) => {
    if (persisted) {
      void recheckAccess(address);
    }
  });
  const send = createSend(instance.origin);
  const replace = history.replaceState.bind(history);
  const write =
    (isNew: boolean): History["pushState"] =>
    (state, unused, url) => {
      replace(state, unused, url);
      send({ type: "better-judge:route", isNew, route: visibleRoute(location.hash) });
    };
  // React Router looks up these methods on each navigation. Install before creating the router.
  history.pushState = write(true);
  history.replaceState = write(false);
  let icon = "";
  const sendLook = (): void => {
    send({ type: "better-judge:look", icon, title: document.title });
  };
  new MutationObserver(sendLook).observe(document.head, {
    characterData: true,
    childList: true,
    subtree: true,
  });
  sendLook();
  const updateIcon = async (): Promise<void> => {
    try {
      icon = await readIcon();
      sendLook();
    } catch (error) {
      reportFailure("favicon.svg", error);
    }
  };
  void updateIcon();
};

export const notifyPage = (
  { instance }: JudgeAddress,
  type: "better-judge:failed" | "better-judge:ready",
): void => {
  createSend(instance.origin)({ type });
};

/** Goes where the history of the tab goes. */
export const followPage = (
  router: ReturnType<typeof createHashRouter>,
  signal: AbortSignal,
): void => {
  globalThis.addEventListener(
    "message",
    ({ data, source }) => {
      const message = source === window.parent ? parsePageMessage(data) : undefined;
      if (message !== undefined) {
        void router.navigate(message.route.slice(1), { replace: true });
      }
    },
    { signal },
  );
};

const recheckAccess = async (address: JudgeAddress): Promise<void> => {
  try {
    if (await isFrameAllowed(address)) {
      return;
    }
  } catch (error) {
    reportFailure("embed", error);
  }
  notifyPage(address, "better-judge:failed");
};
