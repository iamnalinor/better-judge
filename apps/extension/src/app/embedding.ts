import type { createHashRouter } from "react-router";

import { browser } from "@wxt-dev/browser";

import type { ExtensionApi } from "@better-judge/transport-ext";

import type { JudgeAddress } from "../domain/judge-address.ts";
import type { ExtensionMessage } from "../domain/messages.ts";

import { appSearch } from "../domain/app-address.ts";
import { type AppMessage, parsePageMessage, visibleRoute } from "../domain/frame-messages.ts";

/** Whether another page shows this one. Usually it is the page of the judge. */
export const isEmbedded = globalThis.parent !== globalThis.self;

const hasConfirmed = async (message: ExtensionMessage): Promise<boolean> => {
  const answer: unknown = await browser.runtime.sendMessage(message);
  if (typeof answer !== "boolean") {
    throw new TypeError("The background could not answer");
  }
  return answer;
};

/**
Any page can put `app.html` into a frame, so the app starts only right inside a tab of the judge it
was opened for. Elsewhere the page around it could steal clicks and passwords.
*/
export const isFrameAllowed = async (address: JudgeAddress): Promise<boolean> =>
  window.parent === window.top &&
  (await hasConfirmed({ type: "embed", search: appSearch(address) }));

/** Firefox keeps these calls from an extension page inside another one, so the background makes them. */
export const extensionApi: ExtensionApi =
  "declarativeNetRequest" in browser
    ? browser
    : {
        permissions: {
          contains: async ({ origins }) => await hasConfirmed({ type: "has-access", origins }),
        },
        declarativeNetRequest: {
          updateSessionRules: async (rules) => {
            await hasConfirmed({ type: "update-rules", rules });
          },
        },
      };

const createSend =
  (origin: string) =>
  (message: AppMessage): void => {
    window.parent.postMessage(message, origin);
  };

/** Brings back the original page, which is hidden under this one. */
export const returnToSite = ({ instance }: JudgeAddress): void => {
  createSend(instance.origin)({ type: "better-judge:return" });
};

const readIcon = async (): Promise<string> => {
  const response = await fetch("/favicon.svg");
  return `data:image/svg+xml,${encodeURIComponent(await response.text())}`;
};

/**
Connects the frame to the page of the judge around it. The history of the tab belongs to that page:
entries made inside a frame do not survive a reload. So the app adds none, reports its route, and
follows «Back» and «Forward» of the tab.
*/
export const connectToPage = async ({ instance }: JudgeAddress): Promise<void> => {
  const send = createSend(instance.origin);
  const replace = history.replaceState.bind(history);
  const write =
    (isNew: boolean): History["pushState"] =>
    (state, unused, url) => {
      replace(state, unused, url);
      send({ type: "better-judge:route", isNew, route: visibleRoute(location.hash) });
    };
  history.pushState = write(true);
  history.replaceState = write(false);
  send({ type: "better-judge:ready" });
  const icon = await readIcon();
  const sendLook = (): void => {
    send({ type: "better-judge:look", icon, title: document.title });
  };
  new MutationObserver(sendLook).observe(document.head, {
    characterData: true,
    childList: true,
    subtree: true,
  });
  sendLook();
};

/** Goes where the history of the tab goes. */
export const followPage = (router: ReturnType<typeof createHashRouter>): void => {
  globalThis.addEventListener("message", ({ data, source }) => {
    const message = source === window.parent ? parsePageMessage(data) : undefined;
    if (message !== undefined) {
      void router.navigate(message.route.slice(1), { replace: true });
    }
  });
};
