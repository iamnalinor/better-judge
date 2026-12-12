const HOLD_MS = 550;
const FADE_MS = 220;

export const installClassicScrollbarFade = (): (() => void) | undefined => {
  if (document.documentElement.dataset["scrollbars"] !== "classic") {
    return;
  }
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const forcedColors = matchMedia("(forced-colors: active)");
  const animations = new WeakMap<Element, Animation>();

  const showThumb = (event: Event): void => {
    const target = event.target === document ? document.scrollingElement : event.target;
    if (!(target instanceof Element) || forcedColors.matches) {
      return;
    }
    animations.get(target)?.cancel();
    const visible = "var(--scroll-thumb) transparent";
    const fadeMs = reducedMotion.matches ? 0 : FADE_MS;
    const duration = HOLD_MS + fadeMs;
    const animation = target.animate(
      fadeMs === 0
        ? [{ scrollbarColor: visible }, { scrollbarColor: visible }]
        : [
            { scrollbarColor: visible },
            { offset: HOLD_MS / duration, scrollbarColor: visible },
            { scrollbarColor: "transparent transparent" },
          ],
      { duration },
    );
    animations.set(target, animation);
  };

  document.addEventListener("scroll", showThumb, { capture: true, passive: true });
  return () => {
    document.removeEventListener("scroll", showThumb, true);
  };
};
