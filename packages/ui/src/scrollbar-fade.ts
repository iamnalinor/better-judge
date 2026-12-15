const HOLD_MS = 550;
const FADE_MS = 220;

/**
Fades classic OS scrollbars out after scrolling stops (when `:root[data-scrollbars="classic"]` is set).
Handles Chromium painting the viewport scrollbar from `body` even when `html` owns the scroll position.
*/
export const installClassicScrollbarFade = (): (() => void) | undefined => {
  if (
    typeof document === "undefined" ||
    document.documentElement.dataset["scrollbars"] !== "classic"
  ) {
    return undefined;
  }
  document.documentElement.dataset["scrollFade"] = "";
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const forcedColors = matchMedia("(forced-colors: active)");
  const animations = new WeakMap<Element, Animation>();

  const showThumb = (target: Element): void => {
    const previous = animations.get(target);
    const start =
      previous === undefined ? "0%" : getComputedStyle(target).getPropertyValue("--scroll-opacity");
    previous?.cancel();
    const visible = { "--scroll-opacity": "100%" };
    const fadeMs = reducedMotion.matches ? 0 : FADE_MS;
    const duration = HOLD_MS + fadeMs;
    const animation = target.animate(
      fadeMs === 0
        ? [visible, visible]
        : [
            { "--scroll-opacity": start },
            { offset: 100 / duration, ...visible },
            { offset: HOLD_MS / duration, ...visible },
            { "--scroll-opacity": "0%" },
          ],
      { duration },
    );
    animations.set(target, animation);
  };

  const onScroll = ({ target }: Event): void => {
    if (forcedColors.matches) {
      return;
    }
    if (target === document) {
      const root = document.scrollingElement;
      if (root !== null) {
        showThumb(root);
      }
      if (document.body !== root) {
        showThumb(document.body);
      }
    } else if (target instanceof Element) {
      showThumb(target);
    }
  };

  document.addEventListener("scroll", onScroll, { capture: true, passive: true });
  return () => {
    delete document.documentElement.dataset["scrollFade"];
    document.removeEventListener("scroll", onScroll, true);
  };
};
