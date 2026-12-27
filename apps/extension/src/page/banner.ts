import { BANNER_TAG } from "../background/open-tabs.ts";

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

const createCard = (page: Document, onOpen: () => void, onClose: () => void): HTMLElement => {
  const card = createStyled(
    page,
    "div",
    "display:flex;align-items:center;gap:4px;padding:6px;border:1px solid #e4e4e1;border-radius:12px;background:#fff;box-shadow:0 2px 6px rgb(0 0 0 / .06),0 12px 32px rgb(0 0 0 / .16);font:600 14px/20px system-ui,sans-serif",
  );
  const open = createStyled(
    page,
    "button",
    "margin:0;padding:8px 14px;border:0;border-radius:8px;background:#1c1c1e;color:#fff;font:inherit;cursor:pointer",
  );
  open.type = "button";
  open.textContent = "Открыть в Better Judge";
  open.addEventListener("click", onOpen);
  const close = createStyled(
    page,
    "button",
    "margin:0;width:32px;height:36px;padding:0;border:0;border-radius:8px;background:transparent;color:#5f5f63;font:400 20px/1 system-ui,sans-serif;cursor:pointer",
  );
  close.type = "button";
  close.textContent = "×";
  close.ariaLabel = "Скрыть";
  close.addEventListener("click", onClose);
  card.role = "region";
  card.ariaLabel = "Better Judge";
  card.append(open, close);
  return card;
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
  const form = page.querySelector('input[type="password"]')?.closest("form");
  for (const [vertical, horizontal] of CORNERS) {
    host.style.setProperty("inset", "auto");
    host.style.setProperty(vertical, `${MARGIN}px`);
    host.style.setProperty(horizontal, `${MARGIN}px`);
    if (
      form === undefined ||
      form === null ||
      !isOverlapping(host.getBoundingClientRect(), form.getBoundingClientRect())
    ) {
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
    if (!host.isConnected) {
      lifetime.abort();
    } else {
      schedule();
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

/**
Shows the banner. Closing it hides the banner until the tab is closed. A second call replaces the
banner: after an update of the extension the old one can no longer open anything.
*/
export const showBanner = (
  page: Document,
  memory: Pick<Storage, "getItem" | "setItem">,
  onOpen: () => void,
): { readonly remove: () => void; readonly signal: AbortSignal } | undefined => {
  page.querySelector(BANNER_TAG)?.remove();
  if (isDismissed(memory)) {
    return undefined;
  }
  const host = page.createElement(BANNER_TAG);
  host.style.cssText = "all:initial;z-index:2147483647;color-scheme:light";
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
  host.attachShadow({ mode: "closed" }).append(createCard(page, onOpen, close));
  page.documentElement.append(host);
  placeBanner(page, host);
  return { remove, signal: lifetime.signal };
};
