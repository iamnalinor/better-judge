import { pageState } from "./document-state.ts";

export const APP_TAG = "better-judge-app";

const properties = ["visibility", "overflow-x", "overflow-y", "background-color"] as const;

// The original page can stay hidden for a while before its HTML is parsed and the frame mounts.
const DARK_PAPER = "rgb(20, 20, 20)";
const LIGHT_PAPER = "rgb(250, 250, 248)";
export const loadingBackground = (): string =>
  matchMedia("(prefers-color-scheme: dark)").matches ? DARK_PAPER : LIGHT_PAPER;

/** Keep just these properties in the document so a new extension context can undo the cover. */
const hidePage = (): void => {
  const { dataset, style } = document.documentElement;
  const previous = document.createElement("div").style;
  for (const name of properties) {
    previous.setProperty(name, style.getPropertyValue(name), style.getPropertyPriority(name));
  }
  dataset["betterJudgeStyles"] = previous.cssText;
  for (const name of properties) {
    style.setProperty(
      name,
      name === "background-color" ? loadingBackground() : "hidden",
      "important",
    );
  }
};

const showPage = (): void => {
  const { dataset, style } = document.documentElement;
  const saved = dataset["betterJudgeStyles"];
  if (saved === undefined) {
    return;
  }
  const previous = document.createElement("div").style;
  previous.cssText = saved;
  for (const name of properties) {
    const current = style.getPropertyValue(name);
    const isCover =
      name === "background-color"
        ? current === DARK_PAPER || current === LIGHT_PAPER
        : current === "hidden";
    if (isCover && style.getPropertyPriority(name) === "important") {
      style.setProperty(name, previous.getPropertyValue(name), previous.getPropertyPriority(name));
    }
  }
  delete dataset["betterJudgeStyles"];
};

const clearLegacyCover = (): void => {
  // A previous release did not record the inline styles.
  if (document.documentElement.dataset["betterJudgeStyles"] !== undefined) {
    return;
  }

  const { style } = document.documentElement;
  for (const name of ["visibility", "overflow"]) {
    if (
      (name === "background-color"
        ? ["rgb(20, 20, 20)", "rgb(250, 250, 248)"].includes(style.backgroundColor)
        : style.getPropertyValue(name) === "hidden") &&
      style.getPropertyPriority(name) === "important"
    ) {
      style.removeProperty(name);
    }
  }
};

export const originalTitle = (page: Document): string =>
  page.querySelector<HTMLElement>(APP_TAG)?.dataset["title"] ?? page.title;

/** After a reload the closed shadow root belongs to the old, unreachable extension context. */
export const uncoverPage = (): void => {
  const host = pageState.host ?? document.querySelector<HTMLElement>(APP_TAG);
  if (host !== null) {
    clearLegacyCover();
    document.title = host.dataset["title"] ?? document.title;
    host.remove();
    document.querySelector("link[data-better-judge-icon]")?.remove();
  }
  showPage();
};

const preventRefresh = (signal: AbortSignal): void => {
  // Removing a parsed meta refresh cannot unschedule it. Cancel automatic document navigations
  // where the browser exposes them, leaving user actions and same-document history alone.
  const navigationApi = (globalThis as { navigation?: Navigation }).navigation;
  navigationApi?.addEventListener(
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

/** One deadline from the first hidden paint through permission checks, parsing and React commit. */
export const coverPage = () => {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const restore = (): void => {
    if (controller.signal.aborted) {
      return;
    }

    clearTimeout(timer);
    timer = undefined;
    uncoverPage();
    controller.abort();
  };
  const arm = (): void => {
    if (controller.signal.aborted) {
      return;
    }
    clearTimeout(timer);
    timer = setTimeout(restore, 10_000);
  };
  arm();
  preventRefresh(controller.signal);
  hidePage();
  return {
    signal: controller.signal,
    arm,
    ready: () => {
      clearTimeout(timer);
      timer = undefined;
    },
    restore,
  };
};

export type PageCover = ReturnType<typeof coverPage>;
