import { tabMemory } from "./tab-memory.ts";
import { BANNER_TAG } from "../background/open-tabs.ts";
import { isRoute, type PageMessage, parseAppMessage } from "../domain/frame-messages.ts";
import { APP_STATE, forgetStay, rememberStay, writeRoute } from "./view.ts";

import { APP_TAG, type PageCover } from "./page-cover.ts";

/** Appending a new icon leaves the site's own links intact, even across an extension update. */
const createLook = () => {
  const icon = document.createElement("link");
  icon.rel = "icon";
  icon.dataset["betterJudgeIcon"] = "";
  return (title: string, href: string): void => {
    document.title = title;
    if (href !== "" && icon.href !== href) {
      icon.href = href;
      document.head.append(icon);
    }
  };
};

/** The page cannot reach into a closed shadow root, and its styles do not apply there. */
const createFrame = (src: string) => {
  const isDark = matchMedia("(prefers-color-scheme: dark)").matches;
  const host = document.createElement(APP_TAG);
  host.style.cssText = `all:initial;position:fixed;inset:0;z-index:2147483647;visibility:visible;background:${isDark ? "#141414" : "#fafaf8"}`;
  host.dataset["title"] = document.title;
  const frame = document.createElement("iframe");
  frame.style.cssText = "display:block;width:100%;height:100%;border:0";
  // A title would pop up as a hint over the whole app.
  frame.ariaLabel = "Better Judge";
  frame.allow = "clipboard-write";
  frame.src = src;
  host.attachShadow({ mode: "closed" }).append(frame);
  return { frame, host };
};

type Listeners = {
  readonly frame: HTMLIFrameElement;
  readonly onFailure: () => void;
  readonly onReady: () => void;
  readonly onReturn: () => void;
  readonly setLook: (title: string, icon: string) => void;
  readonly signal: AbortSignal;
};

/** Follows what the app says, and tells it where the history of the tab goes. */
const connectFrame = ({
  frame,
  onFailure,
  onReady,
  onReturn,
  setLook,
  signal,
}: Listeners): void => {
  // Chrome loads the frame from a temporary address, and only the frame knows its real origin.
  let appOrigin: string | undefined;
  let lastRoute = location.hash;
  const receive = ({ data, origin, source }: MessageEvent): void => {
    // Only the frame itself: the page could send the same messages.
    const message =
      source !== null && source === frame.contentWindow ? parseAppMessage(data) : undefined;
    switch (message?.type) {
      case "better-judge:failed": {
        onFailure();
        break;
      }
      case "better-judge:ready": {
        appOrigin = origin;
        onReady();
        break;
      }
      case "better-judge:look": {
        setLook(message.title, message.icon);
        break;
      }
      case "better-judge:route": {
        lastRoute = message.route;
        writeRoute(history, `${location.pathname}${message.route}`, message.isNew);
        break;
      }
      case "better-judge:return": {
        onReturn();
        break;
      }
      case undefined: {
        break;
      }
    }
  };
  const follow = (): void => {
    if (appOrigin === undefined || !isRoute(location.hash) || location.hash === lastRoute) {
      return;
    }

    lastRoute = location.hash;
    const go: PageMessage = { type: "better-judge:go", route: location.hash };
    frame.contentWindow?.postMessage(go, appOrigin);
  };
  globalThis.addEventListener("message", receive, { signal });
  globalThis.addEventListener("popstate", follow, { signal });
  globalThis.addEventListener("hashchange", follow, { signal });
  // Removing a parsed meta refresh cannot unschedule it. Cancel automatic document navigations
  // where the browser exposes them, leaving user actions and same-document history alone.
  window.navigation?.addEventListener(
    "navigate",
    (event) => {
      if (
        event.cancelable &&
        !event.userInitiated &&
        !event.destination.sameDocument &&
        event.navigationType !== "traverse"
      ) {
        event.preventDefault();
      }
    },
    { signal },
  );
};

type Options = {
  readonly cover: PageCover;
  readonly getReturnUrl: () => undefined | string;
  readonly onReturn: () => void;
  readonly src: string;
};

let afterReturn: AbortController | undefined;

/** Never copy the original URL (which may contain SID) into the app history or storage. */
const rememberPage = () => {
  afterReturn?.abort();
  const { href } = location;
  const state: unknown = history.state;
  const restore = (): void => {
    if (history.state === APP_STATE) {
      history.replaceState(state, "", href);
    }
  };
  return (): void => {
    restore();
    afterReturn = new AbortController();
    globalThis.addEventListener("popstate", restore, { signal: afterReturn.signal });
  };
};

/** Returns the explicit way back. A failed start must not opt the user out of automatic opening. */
export const replacePage = ({ cover, getReturnUrl, onReturn, src }: Options): (() => void) => {
  document.querySelector(BANNER_TAG)?.remove();
  const restoreHistory = rememberPage();
  const { frame, host } = createFrame(src);
  const leave = (): void => {
    if (cover.signal.aborted) {
      return;
    }
    const url = getReturnUrl();
    rememberStay(tabMemory);
    cover.restore();
    if (url !== undefined) {
      location.replace(url);
    }
  };
  cover.signal.addEventListener(
    "abort",
    () => {
      restoreHistory();
      onReturn();
    },
    { once: true },
  );
  connectFrame({
    frame,
    onFailure: cover.restore,
    onReady: () => {
      cover.ready();
      forgetStay(tabMemory);
      frame.focus();
    },
    onReturn: leave,
    setLook: createLook(),
    signal: cover.signal,
  });
  document.documentElement.append(host);
  return leave;
};
