import { type ComponentType, type RefObject, useEffect, useRef, useSyncExternalStore } from "react";
import { Navigate, Outlet, useLocation, useMatch, useParams } from "react-router";

import {
  AccountMenu,
  BrandMark,
  BrandWordmark,
  ConnectionBanner,
  contestHref,
  ContestNavTabs,
  ContestProgressBadge,
  ContestsSkeleton,
  DeadlineBadge,
  Empty,
  LAYOUT_EDGE,
  LAYOUT_PAGE,
  preloadMonaco,
  RunPageSkeleton,
  RunsSkeleton,
  StandingsSkeleton,
  StatementSkeleton,
  Toaster,
  useActiveUser,
  useContestApp,
  useContestStatusQuery,
  useRouterAdapter,
} from "@better-judge/ui";

import type { DevTweaksStore } from "./dev-tweaks.ts";

import { DevPanel } from "./dev-panel.tsx";
import { liveTarget } from "./live/target.ts";
import { RouteError } from "./route-error.tsx";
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
  const previousPathRef = useRef(pathname);

  useEffect(() => {
    if (previousPathRef.current === pathname) {
      return;
    }
    previousPathRef.current = pathname;

    globalThis.scrollTo(0, 0);
    const mainEl = mainRef.current;
    if (mainEl === null || pathname === contestHref.login()) {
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

const LoginHeader = () => (
  <header className="@container border-b border-rule" data-site-header="">
    <div className={`${LAYOUT_EDGE} flex min-h-15 items-center py-2`}>
      <span className="flex min-h-11 items-center gap-2 text-[18px] leading-none font-bold tracking-[-0.01em]">
        <BrandMark />
        <span className="sr-only @min-[22rem]:not-sr-only @min-[22rem]:whitespace-nowrap">
          <BrandWordmark />
        </span>
      </span>
      <div className="flex-1" />
      <ThemeToggle />
    </div>
  </header>
);

type HeaderBarProps = {
  readonly contestId: string | undefined;
};

const BrandLink = ({ compact }: { readonly compact: boolean }) => {
  const router = useRouterAdapter();
  const Link = router.Link;
  return (
    <Link
      className="quiet hit-44 relative flex min-h-11 flex-none items-center gap-2 text-[18px] leading-none font-bold tracking-[-0.01em] text-ink"
      title="Все контесты"
      to={contestHref.list(router.basePath)}
    >
      <BrandMark />
      <span
        className={
          compact
            ? "sr-only @7xl:not-sr-only @7xl:whitespace-nowrap"
            : "sr-only @min-[22rem]:not-sr-only @min-[22rem]:whitespace-nowrap"
        }
      >
        <BrandWordmark />
      </span>
    </Link>
  );
};

const HeaderBar = ({ contestId }: HeaderBarProps) => {
  const router = useRouterAdapter();
  const Link = router.Link;
  const contestProps = contestId === undefined ? {} : { contestId };

  const app = useContestApp();
  const status = useContestStatusQuery(
    contestId === undefined ? undefined : { instance: app.instance, contestId },
  ).data;
  const first = status?.problems[0];

  return (
    <header
      className="@container sticky top-0 z-30 border-b border-rule bg-paper"
      data-site-header=""
    >
      <ConnectionBanner />
      <div
        className={`${LAYOUT_EDGE} grid min-h-15 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-2 sm:gap-x-4 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:gap-x-6`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <BrandLink compact={contestId !== undefined} />
          {status !== undefined && contestId !== undefined && (
            <>
              <span aria-hidden="true" className="hidden text-faint lg:inline">
                /
              </span>
              <span className="flex min-w-0 items-baseline gap-2 text-subhead">
                <Link
                  className="flex min-w-0 items-baseline gap-2 rounded-md transition-opacity hover:opacity-75"
                  onFocus={preloadMonaco}
                  onMouseEnter={preloadMonaco}
                  title={
                    first === undefined
                      ? status.title
                      : `К задаче ${first.shortName}. ${first.title}`
                  }
                  to={
                    first === undefined
                      ? contestHref.runs(router.basePath, contestId)
                      : contestHref.problem(router.basePath, contestId, first.id)
                  }
                >
                  <span className="hidden font-semibold text-muted lg:inline">{contestId}</span>
                  <span className="truncate text-ink">{status.title}</span>
                </Link>
                <ContestProgressBadge contestId={contestId} />
              </span>
            </>
          )}
        </div>
        {status !== undefined && (
          <div className="col-span-2 row-start-2 flex min-w-0 items-center justify-between gap-2 md:contents">
            <ContestNavTabs
              className="-ml-2 scrollbar-none overflow-x-auto overflow-y-hidden sm:-ml-3 md:col-start-2 md:row-start-1 md:ml-0 md:overflow-visible"
              {...contestProps}
            />
            <DeadlineBadge className="flex md:hidden" compact {...contestProps} />
          </div>
        )}
        <div className="flex items-center gap-x-3 justify-self-end md:col-start-3 md:row-start-1 lg:gap-x-5">
          <DeadlineBadge className="hidden md:flex xl:hidden" compact {...contestProps} />
          <DeadlineBadge className="hidden xl:flex" {...contestProps} />
          <div className="flex items-center gap-2">
            <AccountMenu {...contestProps} />
            <ThemeToggle />
          </div>
        </div>
      </div>
    </header>
  );
};

export const AppShellError = () => <RouteError header={<HeaderBar contestId={undefined} />} />;

const LiveContest = ({ contestId }: { readonly contestId: string }) => {
  const { instance } = useContestApp();
  const status = useContestStatusQuery({ instance, contestId }).data;
  // Some judges omit the started flag and withhold the problem list until the scheduled start.
  const isScheduled =
    status?.phase === undefined &&
    status?.startsAt !== undefined &&
    status.serverTime !== undefined &&
    status.startsAt > status.serverTime;
  if (isScheduled || status?.phase === "notStarted") {
    return (
      <main>
        <Empty title="Контест не начался" />
      </main>
    );
  }
  return <Outlet />;
};

type AppShellViewProps = {
  readonly isRestoring?: boolean;
  readonly store: DevTweaksStore;
};

const restoreSkeleton = (pathname: string, contestId: string | undefined) => {
  if (contestId === undefined) {
    return <ContestsSkeleton />;
  }
  const segments = pathname.split("/", 5);
  const screen = segments[3];
  if (screen === "standings") {
    return <StandingsSkeleton />;
  }
  if (screen === "runs") {
    const runId = segments[4];
    return runId === undefined || runId === "" ? <RunsSkeleton /> : <RunPageSkeleton />;
  }
  return <StatementSkeleton />;
};

const MockOutlet = ({
  contestId,
  pathname,
}: {
  readonly contestId: string | undefined;
  readonly pathname: string;
}) => {
  const activeUser = useActiveUser();
  if (liveTarget === undefined && activeUser === undefined && pathname === contestHref.list()) {
    return <Navigate replace to={contestHref.login()} />;
  }
  return liveTarget === undefined || contestId === undefined ? (
    <Outlet />
  ) : (
    <LiveContest contestId={contestId} />
  );
};

const AppShellView = ({ store, isRestoring = false }: AppShellViewProps) => {
  const { pathname } = useLocation();
  const { contestId } = useParams<{ contestId?: string }>();
  const mainRef = useRef<HTMLDivElement | null>(null);
  const isStandingsPage = useMatch("/contests/:contestId/standings") !== null;
  const { features } = useSyncExternalStore(store.subscribe, store.getSnapshot);

  useRouteScrollAndFocus(pathname, mainRef);

  return (
    <div className="flex min-h-dvh flex-col bg-paper text-ink">
      <a
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:border focus:border-rule focus:bg-card focus:px-3 focus:py-2 focus:text-subhead focus:font-semibold focus:text-ink focus:shadow-md"
        href="#main-content"
      >
        Перейти к содержимому
      </a>
      {pathname === contestHref.login() ? (
        <LoginHeader />
      ) : (
        <HeaderBar contestId={isRestoring ? undefined : contestId} />
      )}
      <div
        className="flex min-w-0 flex-1 flex-col outline-none"
        id="main-content"
        ref={mainRef}
        tabIndex={-1}
      >
        {isStandingsPage && features.demoStandings && (
          <p className={`${LAYOUT_PAGE} pt-4 text-subhead text-muted`}>
            Демонстрационные результаты · вымышленные участники и места
          </p>
        )}
        {isRestoring ? (
          restoreSkeleton(pathname, contestId)
        ) : (
          <MockOutlet contestId={contestId} pathname={pathname} />
        )}
      </div>
      <Toaster />
      {liveTarget === undefined && <DevPanel store={store} />}
    </div>
  );
};

/** Builds the router layout component wired to the local dev-workbench store. */
export const createMockAppShell = (store: DevTweaksStore, isRestoring = false): ComponentType => {
  const MockAppShell = () => <AppShellView isRestoring={isRestoring} store={store} />;
  return MockAppShell;
};
