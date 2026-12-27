import { BANNER_TAG } from "../background/open-tabs.ts";
import { type PageMessage, parseAppMessage } from "../domain/frame-messages.ts";
import { isRecord } from "../domain/messages.ts";
import { startHistory } from "./app-history.ts";
import { pageState } from "./document-state.ts";
import { APP_TAG, type PageCover } from "./page-cover.ts";
import { tabMemory } from "./tab-memory.ts";
import { forgetStay, rememberStay } from "./view.ts";

/** Appending a new icon leaves the site's own links intact, even across an extension update. */
const createLook = () => {
  const icon = document.createElement("link");
  icon.rel = "icon";
  icon.dataset["betterJudgeIcon"] = "";
  return (title: string, href: string): void => {
    document.title = title;
    if (href === "" || icon.href === href) {
      return;
    }

    icon.href = href;
    document.head.append(icon);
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

const isIdentity = (data: unknown, origin: string): data is { nonce: string } =>
  /^(?:chrome|moz)-extension:\/\//u.test(origin) &&
  isRecord(data) &&
  data["type"] === "better-judge:identify" &&
  typeof data["nonce"] === "string";

type Listeners = {
  readonly expectedOrigin: string;
  readonly routes: ReturnType<typeof startHistory>;
  readonly frame: HTMLIFrameElement;
  readonly onIdentify: (nonce: string) => void;
  readonly onFailure: () => void;
  readonly onReady: () => void;
  readonly setLook: (title: string, icon: string) => void;
  readonly signal: AbortSignal;
};

/** Follows what the app says, and tells it where the history of the tab goes. */
const connectFrame = ({
  frame,
  routes,
  expectedOrigin,
  onIdentify,
  onFailure,
  onReady,
  setLook,
  signal,
}: Listeners): void => {
  const isFrame = (source: unknown): boolean =>
    source !== null && Object.is(source, frame.contentWindow);
  const receive = ({ data, origin, source, isTrusted }: MessageEvent): void => {
    // Only the frame itself: the page could send the same messages, or dispatch an event that
    // copies the origin and the window of the frame.
    if (!isTrusted || origin !== expectedOrigin || !isFrame(source)) {
      return;
    }
    const message = parseAppMessage(data);
    switch (message?.type) {
      case "better-judge:failed": {
        onFailure();
        break;
      }
      case "better-judge:ready": {
        routes.ready((route) => {
          const go: PageMessage = { type: "better-judge:go", route };
          frame.contentWindow?.postMessage(go, origin);
        });
        onReady();
        break;
      }
      case "better-judge:look": {
        setLook(message.title, message.icon);
        break;
      }
      case "better-judge:route": {
        routes.write(message.route, message.isNew);
        break;
      }
      case undefined: {
        break;
      }
    }
  };
  const identify = ({ data, origin, source, isTrusted }: MessageEvent): void => {
    if (!isTrusted || origin !== expectedOrigin || !isFrame(source) || !isIdentity(data, origin)) {
      return;
    }
    pageState.writer = data.nonce;
    onIdentify(data.nonce);
    frame.contentWindow?.postMessage(data.nonce, origin);
  };
  globalThis.addEventListener("message", identify, { signal });
  globalThis.addEventListener("message", receive, { signal });
};

type Options = {
  readonly cover: PageCover;
  readonly lifetime?: AbortSignal;
  readonly onIdentify?: (nonce: string) => void;
  readonly onReady?: () => void;
  readonly getReturnUrl: (isExplicit: boolean) => string | undefined;
  readonly onReturn: () => void;
  readonly src: string;
  readonly extensionId?: string;
};

const trackFrameDeadline = (frame: HTMLIFrameElement, cover: PageCover) => {
  let hasLoadedOnce = false;
  let isAwaitingReady = true;
  frame.addEventListener(
    "load",
    () => {
      if (!hasLoadedOnce || isAwaitingReady) {
        return;
      }
      isAwaitingReady = true;
      cover.arm();
    },
    { signal: cover.signal },
  );
  return {
    identify: () => {
      isAwaitingReady = true;
      cover.arm();
    },
    ready: () => {
      hasLoadedOnce = true;
      isAwaitingReady = false;
      cover.ready();
    },
  };
};

const frameOrigin = (src: string, extensionId: string | undefined): string => {
  const url = new URL(src);
  return url.protocol === "chrome-extension:"
    ? `chrome-extension://${extensionId}`
    : `${url.protocol}//${url.host}`;
};

/** Returns the explicit way back. A failed start must not opt the user out of automatic opening. */
export const replacePage = ({
  cover,
  lifetime,
  extensionId,
  getReturnUrl,
  onReturn,
  src,
  onIdentify,
  onReady,
}: Options): (() => void) => {
  document.querySelector(BANNER_TAG)?.remove();
  const routes = startHistory(src, cover, lifetime);
  let isExplicit = false;
  const { frame, host } = createFrame(src);
  const leave = (): void => {
    if (cover.signal.aborted) {
      return;
    }
    isExplicit = true;
    rememberStay(tabMemory);
    cover.restore();
  };
  const observer = new MutationObserver(() => {
    if (!host.isConnected) {
      cover.restore();
    }
  });
  cover.signal.addEventListener(
    "abort",
    () => {
      observer.disconnect();
      pageState.host = undefined;
      pageState.writer = undefined;
      const url = routes.isOwned() ? getReturnUrl(isExplicit) : undefined;
      routes.restore(url === undefined);
      if (url !== undefined) {
        location.replace(url);
      }
      onReturn();
    },
    { once: true },
  );
  // Chrome redirects a dynamic resource URL to the stable extension origin.
  const deadline = trackFrameDeadline(frame, cover);
  connectFrame({
    routes,
    frame,
    expectedOrigin: frameOrigin(src, extensionId),
    onIdentify: (nonce) => {
      deadline.identify();
      onIdentify?.(nonce);
    },
    onFailure: cover.restore,
    onReady: () => {
      deadline.ready();
      onReady?.();
      forgetStay(tabMemory);
      frame.focus();
    },
    setLook: createLook(),
    signal: cover.signal,
  });
  pageState.host = host;
  document.documentElement.append(host);
  observer.observe(document.documentElement, { childList: true });
  observer.observe(document, { childList: true });
  return leave;
};
