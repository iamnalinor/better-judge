const TAG = "better-judge-banner";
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
  card.append(open, close);
  return card;
};

/** Shows the banner once per page. Closing it hides the banner until the tab is closed. */
export const showBanner = (
  page: Document,
  memory: Pick<Storage, "getItem" | "setItem">,
  onOpen: () => void,
): HTMLElement | undefined => {
  if (page.querySelector(TAG) !== null || isDismissed(memory)) {
    return undefined;
  }
  const host = page.createElement(TAG);
  host.style.cssText =
    "all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647;color-scheme:light";
  const close = (): void => {
    host.remove();
    try {
      memory.setItem(DISMISSED_KEY, "1");
    } catch {
      // The banner returns on the next page when the judge has no storage.
    }
  };
  host.attachShadow({ mode: "closed" }).append(createCard(page, onOpen, close));
  page.documentElement.append(host);
  return host;
};
