import { type ComponentType, type RefObject, useEffect, useRef } from "react";
import { Outlet, useLocation, useParams } from "react-router";

import {
  AccountMenu,
  BackToContestsLink,
  BrandMark,
  BrandWordmark,
  ConnectionBanner,
  contestHref,
  ContestNavTabs,
  DeadlineBadge,
  LAYOUT_EDGE,
  Toaster,
  useRouterAdapter,
} from "@better-judge/ui";

import type { DevTweaksStore } from "./dev-tweaks.ts";

import { DevPanel } from "./dev-panel.tsx";
import { ThemeToggle } from "./theme-toggle.tsx";

const isTextEntryElement = (el: Element | null): boolean =>
  el !== null &&
  (el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLElement && el.isContentEditable));

const didFocusPageHeading = (mainEl: HTMLElement): boolean => {
  const heading = mainEl.querySelector("h1");
  if (!(heading instanceof HTMLElement)) {
    return false;
  }
  if (!heading.hasAttribute("tabindex")) {
    heading.tabIndex = -1;
  }
  heading.focus({ preventScroll: true });
  return true;
};

const useRouteScrollAndFocus = (pathname: string, mainRef: RefObject<HTMLElement | null>): void => {
  const isFirstMountRef = useRef(true);

  useEffect(() => {
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      return;
    }

    globalThis.scrollTo(0, 0);
    const mainEl = mainRef.current;
    if (mainEl === null) {
      return;
    }

    let isCancelled = false;
    let observer: MutationObserver | null = null;
    const rafId = globalThis.requestAnimationFrame(() => {
      if (
        isCancelled ||
        isTextEntryElement(document.activeElement) ||
        didFocusPageHeading(mainEl)
      ) {
        return;
      }
      observer = new MutationObserver(() => {
        if (
          isCancelled ||
          isTextEntryElement(document.activeElement) ||
          !didFocusPageHeading(mainEl)
        ) {
          return;
        }
        observer?.disconnect();
        observer = null;
      });
      observer.observe(mainEl, { childList: true, subtree: true });
    });

    return () => {
      isCancelled = true;
      globalThis.cancelAnimationFrame(rafId);
      observer?.disconnect();
    };
  }, [mainRef, pathname]);
};

type HeaderBarProps = {
  readonly contestId: string | undefined;
};

const HeaderBar = ({ contestId }: HeaderBarProps) => {
  const router = useRouterAdapter();
  const Link = router.Link;
  const contestProps = contestId === undefined ? {} : { contestId };

  return (
    <header className="sticky top-0 z-30 border-b border-rule bg-paper/92 backdrop-blur-md">
      <div
        className={`${LAYOUT_EDGE} flex min-h-13 items-center justify-between gap-3 sm:min-h-15`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
          <Link
            className="bj-press hit-44 relative flex min-h-10 shrink-0 items-center gap-2.5 rounded-md px-1 text-subhead font-semibold tracking-tight text-ink no-underline"
            to={contestHref.list(router.basePath)}
          >
            <BrandMark />
            <span className="whitespace-nowrap">
              <BrandWordmark />
            </span>
          </Link>
          <BackToContestsLink />
          <div className="min-w-0 overflow-x-auto">
            <ContestNavTabs {...contestProps} />
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <DeadlineBadge {...contestProps} />
          <ThemeToggle />
          <AccountMenu {...contestProps} />
        </div>
      </div>
      <ConnectionBanner />
    </header>
  );
};

type AppShellViewProps = {
  readonly store: DevTweaksStore;
};

const AppShellView = ({ store }: AppShellViewProps) => {
  const location = useLocation();
  const params = useParams<{ contestId?: string }>();
  const mainRef = useRef<HTMLElement | null>(null);
  const contestId = params.contestId;

  useRouteScrollAndFocus(location.pathname, mainRef);

  return (
    <div className="flex min-h-dvh flex-col bg-paper text-ink">
      <a
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:border focus:border-rule focus:bg-card focus:px-3 focus:py-2 focus:text-subhead focus:font-semibold focus:text-ink focus:shadow-md"
        href="#main-content"
      >
        Перейти к содержимому
      </a>
      <HeaderBar contestId={contestId} />
      <main className="min-w-0 flex-1 outline-none" id="main-content" ref={mainRef} tabIndex={-1}>
        <Outlet />
      </main>
      <Toaster />
      <DevPanel store={store} />
    </div>
  );
};

/** Builds the router layout component wired to the local dev-workbench store. */
export const createMockAppShell = (store: DevTweaksStore): ComponentType => {
  const MockAppShell = () => <AppShellView store={store} />;
  return MockAppShell;
};
