import { BRAND_MARK_COLOR, BRAND_MARK_PATH } from "@better-judge/ui/brand-mark";

import { BANNER_TAG } from "../background/open-tabs.ts";
import { BANNER_FONT, loadBannerFont } from "./banner-font.ts";

const DISMISSED_KEY = "better-judge:banner-closed";

/** Styles go through CSSOM, which works under any content security policy of the judge. */
const createStyled = <Tag extends "button" | "div" | "span">(
  page: Document,
  tag: Tag,
  css: string,
): HTMLElementTagNameMap[Tag] => {
  const element = page.createElement(tag);
  element.style.cssText = css;
  return element;
};

const isDismissed = (memory: Pick<Storage, "getItem">): boolean => {
  try {
    return memory.getItem(DISMISSED_KEY) !== null;
  } catch {
    return false;
  }
};

const SVG = "http://www.w3.org/2000/svg";

type Icon = {
  readonly line: string;
  readonly size: number;
  readonly thickness: number;
  readonly viewBox: string;
};

const LOGO: Icon = {
  line: BRAND_MARK_PATH,
  size: 26,
  thickness: 3,
  viewBox: "0 0 32 32",
};
const CROSS: Icon = {
  line: "M3 3l8 8M11 3l-8 8",
  size: 14,
  thickness: 1.7,
  viewBox: "0 0 14 14",
};

const createIcon = (page: Document, { line, size, thickness, viewBox }: Icon): SVGSVGElement => {
  const icon = page.createElementNS(SVG, "svg");
  icon.setAttribute("viewBox", viewBox);
  icon.setAttribute("aria-hidden", "true");
  icon.style.cssText = `display:block;flex:none;width:${size}px;height:${size}px;fill:none;stroke:currentColor;stroke-width:${thickness};stroke-linecap:round;stroke-linejoin:round`;
  const path = page.createElementNS(SVG, "path");
  path.setAttribute("d", line);
  icon.append(path);
  return icon;
};

/** One surface in the color of the logo, `--brand-mark`: the judge's page has none of our styles. */
const CARD = `display:flex;align-items:center;border-radius:12px;background:${BRAND_MARK_COLOR};color:#fff;box-shadow:0 2px 6px rgb(0 0 0 / .1),0 10px 28px rgb(0 0 0 / .2);font:600 14px/20px "${BANNER_FONT}",system-ui,sans-serif`;
const BUTTON =
  "display:flex;align-items:center;box-sizing:border-box;height:44px;margin:0;border:0;background:transparent;color:inherit;font:inherit;cursor:pointer;outline-offset:-4px";

const createButton = (page: Document, css: string, onClick: () => void): HTMLButtonElement => {
  const button = createStyled(page, "button", `${BUTTON};${css}`);
  button.type = "button";
  button.addEventListener("click", onClick);
  // Inline styles have no `:hover`.
  button.addEventListener("pointerenter", (event) => {
    if (event.pointerType === "mouse") {
      button.style.background = "rgb(255 255 255 / .12)";
    }
  });
  button.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "mouse") {
      button.style.background = "transparent";
    }
  });
  button.addEventListener("focus", () => {
    if (button.matches(":focus-visible")) {
      button.style.outline = "2px solid #fff";
    }
  });
  button.addEventListener("blur", () => {
    button.style.removeProperty("outline");
  });
  return button;
};

const createCard = (page: Document, onOpen: () => void, onClose: () => void) => {
  const card = createStyled(page, "div", CARD);
  const open = createButton(
    page,
    "gap:8px;padding:0 13px 0 11px;border-radius:12px 0 0 12px;white-space:nowrap",
    onOpen,
  );
  const label = page.createTextNode("");
  open.append(createIcon(page, LOGO), label);
  const divider = createStyled(
    page,
    "span",
    "width:1px;height:20px;background:rgb(255 255 255 / .22)",
  );
  const close = createButton(page, "padding:0 14px;border-radius:0 12px 12px 0", onClose);
  close.append(createIcon(page, CROSS));

  card.role = "region";
  card.ariaLabel = "Better Judge";
  card.append(open, divider, close);
  const translate = (locale: "en" | "ru") => {
    label.data = locale === "en" ? "Open in Better Judge" : "Открыть в Better Judge";
    close.ariaLabel = locale === "en" ? "Dismiss" : "Скрыть";
  };
  return { card, translate };
};

const MARGIN = 16;
const CORNERS = [
  ["bottom", "right"],
  ["bottom", "left"],
  ["top", "right"],
  ["top", "left"],
] as const;

const isOverlapping = (a: DOMRect, b: DOMRect): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
Puts the banner into the first corner where it does not cover the sign-in form. In a window with no
such corner it goes below the content of the page.
*/
const placeBanner = (page: Document, host: HTMLElement): void => {
  host.style.setProperty("position", "fixed");
  const forms = [...page.querySelectorAll('form:has(input[type="password"])')]
    .map((form) => form.getBoundingClientRect())
    .filter((rect) => rect.width > 0 && rect.height > 0);
  for (const [vertical, horizontal] of CORNERS) {
    host.style.setProperty("inset", "auto");
    host.style.setProperty(vertical, `${MARGIN}px`);
    host.style.setProperty(horizontal, `${MARGIN}px`);
    const banner = host.getBoundingClientRect();
    if (forms.every((form) => !isOverlapping(banner, form))) {
      return;
    }
  }
  host.style.setProperty("position", "absolute");
  host.style.setProperty(
    "inset",
    `${page.documentElement.scrollHeight + MARGIN}px auto auto ${MARGIN}px`,
  );
};

/** Reinjection and external removal must release both layout and runtime listeners. */
const followLayout = (page: Document, host: HTMLElement): AbortController => {
  const lifetime = new AbortController();
  const view = page.defaultView;
  let frame = 0;
  const schedule = (): void => {
    if (view !== null && frame === 0) {
      frame = view.requestAnimationFrame(() => {
        frame = 0;
        if (host.isConnected) {
          placeBanner(page, host);
        }
      });
    }
  };
  const changes = new MutationObserver(() => {
    if (host.isConnected) {
      schedule();
    } else {
      lifetime.abort();
    }
  });
  changes.observe(page.documentElement, { childList: true, subtree: true });
  const size = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : undefined;
  size?.observe(page.body);
  view?.addEventListener("resize", schedule);
  view?.addEventListener("scroll", schedule, true);
  lifetime.signal.addEventListener(
    "abort",
    () => {
      changes.disconnect();
      size?.disconnect();
      view?.cancelAnimationFrame(frame);
      view?.removeEventListener("resize", schedule);
      view?.removeEventListener("scroll", schedule, true);
    },
    { once: true },
  );
  return lifetime;
};

const createHost = (page: Document) => {
  loadBannerFont(page);
  const host = page.createElement(BANNER_TAG);
  host.style.cssText = "all:initial;z-index:2147483647;color-scheme:light";
  return host;
};
/**
Shows the banner. Closing it hides the banner until the tab is closed. A second call replaces the
banner: after an update of the extension the old one can no longer open anything.
*/
export const showBanner = (
  page: Document,
  memory: Pick<Storage, "getItem" | "setItem">,
  { onOpen, locale }: { readonly onOpen: () => void; readonly locale: "en" | "ru" },
):
  | undefined
  | {
      readonly translate: (locale: "en" | "ru") => void;
      readonly remove: () => void;
      readonly signal: AbortSignal;
    } => {
  page.querySelector(BANNER_TAG)?.remove();
  if (isDismissed(memory)) {
    return undefined;
  }
  const host = createHost(page);
  const lifetime = followLayout(page, host);
  const remove = (): void => {
    lifetime.abort();
    host.remove();
  };
  const close = (): void => {
    remove();
    try {
      memory.setItem(DISMISSED_KEY, "1");
    } catch {
      // The banner returns on the next page when the judge has no storage.
    }
  };
  const content = createCard(page, onOpen, close);
  const translate = (value: "en" | "ru") => {
    host.lang = value;
    content.translate(value);
    if (host.isConnected) {
      placeBanner(page, host);
    }
  };
  translate(locale);
  host.attachShadow({ mode: "closed" }).append(content.card);
  page.documentElement.append(host);
  placeBanner(page, host);
  return { translate, remove, signal: lifetime.signal };
};
