import { tabMemory } from "./tab-memory.ts";
import { BANNER_TAG } from "../background/open-tabs.ts";
import { isRoute, type PageMessage, parseAppMessage } from "../domain/frame-messages.ts";
import { clearRoute, forgetStay, rememberStay, writeRoute } from "./view.ts";

export const APP_TAG = "better-judge-app";
/** An app that says nothing for this long has not started, and the original page comes back. */
const START_TIMEOUT_MS = 10_000;

const ICONS = 'link[rel~="icon"]';

/** Hides the page without touching its content. Styles set this way work under any policy. */
export const hidePage = (): void => {
  const { style } = document.documentElement;
  style.setProperty("visibility", "hidden", "important");
  style.setProperty("overflow", "hidden", "important");
};

export const showPage = (): void => {
  const { style } = document.documentElement;
  style.removeProperty("visibility");
  style.removeProperty("overflow");
};

/** Gives the tab the title and the icon of the app. The result brings the original ones back. */
const createLook = () => {
  const { title: original } = document;
  const icons = [...document.querySelectorAll(ICONS)];
  const icon = document.createElement("link");
  icon.rel = "icon";
  return {
    set: (title: string, href: string): void => {
      document.title = title;
      if (icon.href === href) {
        return;
      }
      icon.href = href;
      for (const old of icons) {
        old.remove();
      }
      document.head.append(icon);
    },
    restore: (): void => {
      document.title = original;
      icon.remove();
      document.head.append(...icons);
    },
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
  readonly onReady: () => void;
  readonly onReturn: () => void;
  readonly setLook: (title: string, icon: string) => void;
  readonly signal: AbortSignal;
};

/** Follows what the app says, and tells it where the history of the tab goes. */
const connectFrame = ({ frame, onReady, onReturn, setLook, signal }: Listeners): void => {
  // Chrome loads the frame from a temporary address, and only the frame knows its real origin.
  let { origin: appOrigin } = location;
  const receive = ({ data, origin, source }: MessageEvent): void => {
    // Only the frame itself: the page could send the same messages.
    const message = source === frame.contentWindow ? parseAppMessage(data) : undefined;
    switch (message?.type) {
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
    if (!isRoute(location.hash)) {
      return;
    }

    const go: PageMessage = { type: "better-judge:go", route: location.hash };
    frame.contentWindow?.postMessage(go, appOrigin);
  };
  globalThis.addEventListener("message", receive, { signal });
  globalThis.addEventListener("popstate", follow, { signal });
};

type Options = {
  /** Called when the original page is back. */
  readonly getReturnUrl: () => string | undefined;
  readonly onReturn: () => void;
  /** Address of `app.html` with the contest. */
  readonly src: string;
};

/**
Shows Better Judge over the whole judge page, which stays loaded and hidden under it. The address
and the history remain those of the judge; the app keeps its route in the part after `#`. Returns
the way back, or nothing if the page has already been replaced.
*/
export const replacePage = ({ getReturnUrl, onReturn, src }: Options): (() => void) | undefined => {
  if (document.querySelector(APP_TAG) !== null) {
    return undefined;
  }
  document.querySelector(BANNER_TAG)?.remove();
  const { pathname, search } = location;
  const { frame, host } = createFrame(src);
  const look = createLook();
  const listeners = new AbortController();
  const restore = (): void => {
    clearTimeout(timer);
    listeners.abort();
    const url = getReturnUrl();
    host.remove();
    look.restore();
    showPage();
    clearRoute(history, { pathname, search });
    if (url !== undefined) {
      location.replace(url);
      return;
    }
    rememberStay(tabMemory);
    onReturn();
  };
  const timer = setTimeout(restore, START_TIMEOUT_MS);
  connectFrame({
    frame,
    onReady: () => {
      clearTimeout(timer);
      frame.focus();
    },
    onReturn: restore,
    setLook: look.set,
    signal: listeners.signal,
  });
  forgetStay(tabMemory);
  hidePage();
  document.documentElement.append(host);
  return restore;
};
