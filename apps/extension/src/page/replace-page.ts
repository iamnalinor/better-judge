import { BANNER_TAG } from "../background/open-tabs.ts";
import { publicRoute } from "../domain/app-route.ts";
import { type PageMessage, parseAppMessage } from "../domain/frame-messages.ts";
import { isRecord } from "../domain/messages.ts";
import { APP_TAG, type PageCover } from "./page-cover.ts";
import { tabMemory } from "./tab-memory.ts";
import { APP_STATE, forgetStay, rememberStay, writeRoute } from "./view.ts";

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
  onIdentify,
  onFailure,
  onReady,
  setLook,
  signal,
}: Listeners): void => {
  // Chrome loads the frame from a temporary address, and only the frame knows its real origin.
  let appOrigin: string | undefined;
  let lastRoute = location.hash;
  const receive = ({ data, origin, source }: MessageEvent): void => {
    // Only the frame itself: the page could send the same messages.
    if (source === null || !Object.is(source, frame.contentWindow)) {
      return;
    }
    const message = parseAppMessage(data);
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
      case undefined: {
        break;
      }
    }
  };
  const follow = (): void => {
    if (
      appOrigin === undefined ||
      publicRoute(location.hash) === undefined ||
      location.hash === lastRoute
    ) {
      return;
    }

    lastRoute = location.hash;
    // Editing the fragment in the address bar creates an entry without our history state.
    if (history.state === null) {
      writeRoute(history, `${location.pathname}${lastRoute}`, false);
    }
    const go: PageMessage = { type: "better-judge:go", route: location.hash };
    frame.contentWindow?.postMessage(go, appOrigin);
  };
  const identify = ({ data, origin, source, isTrusted }: MessageEvent): void => {
    if (
      !isTrusted ||
      source === null ||
      !Object.is(source, frame.contentWindow) ||
      !isIdentity(data, origin)
    ) {
      return;
    }
    onIdentify(data.nonce);
    frame.contentWindow?.postMessage(data.nonce, origin);
  };
  globalThis.addEventListener("message", identify, { signal });
  globalThis.addEventListener("message", receive, { signal });
  globalThis.addEventListener("popstate", follow, { signal });
  globalThis.addEventListener("hashchange", follow, { signal });
};

type Options = {
  readonly cover: PageCover;
  readonly onIdentify?: (nonce: string) => void;
  readonly onReady?: () => void;
  readonly getReturnUrl: () => string | undefined;
  readonly onReturn: () => void;
  readonly src: string;
};

const cleanup: { afterReturn?: AbortController } = {};

/** Never copy the original URL (which may contain SID) into the app history or storage. */
const rememberPage = () => {
  cleanup.afterReturn?.abort();
  const { href } = location;
  const state: unknown = history.state;
  // The catalog can mount without a router write. Drop eJudge parameters before inserting the frame.
  const route = publicRoute(location.hash) ?? "#/";
  writeRoute(history, `${location.pathname}${route}`, false);
  const restore = (): void => {
    if (history.state === APP_STATE) {
      history.replaceState(state, "", href);
    }
  };
  return (): void => {
    restore();
    cleanup.afterReturn = new AbortController();
    globalThis.addEventListener("popstate", restore, { signal: cleanup.afterReturn.signal });
  };
};

/** Returns the explicit way back. A failed start must not opt the user out of automatic opening. */
export const replacePage = ({
  cover,
  getReturnUrl,
  onReturn,
  src,
  onIdentify,
  onReady,
}: Options): (() => void) => {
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
    onIdentify: onIdentify ?? (() => undefined),
    onFailure: cover.restore,
    onReady: () => {
      onReady?.();
      cover.ready();
      forgetStay(tabMemory);
      frame.focus();
    },
    setLook: createLook(),
    signal: cover.signal,
  });
  document.documentElement.append(host);
  return leave;
};
