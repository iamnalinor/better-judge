import { type JSX, type RefObject, useLayoutEffect, useRef, useState } from "react";

import { useCapabilities, useRouterAdapter, useSession } from "../app/contest-app-provider.tsx";
import { preloadMonaco } from "../editor/monaco-loader.ts";
import { contestHref } from "../router/paths.ts";
import { useStandingsAvailability } from "../screens/parts/session-queries.ts";
import { useContestRoute } from "../screens/parts/use-contest-route.ts";

export type ContestNavTabsProps = {
  readonly contestId?: string;
  readonly className?: string;
};

type ActiveSection = "problems" | "runs" | "standings" | null;

const EMPTY_REF = { instance: { origin: "", entryPath: "" }, contestId: "" } as const;

const resolveActiveSection = (
  pathname: string,
  basePath: string,
  contestId: string,
): ActiveSection => {
  const runsHref = contestHref.runs(basePath, contestId);
  if (pathname === runsHref || pathname.startsWith(`${runsHref}/`)) {
    return "runs";
  }
  if (pathname === contestHref.standings(basePath, contestId)) {
    return "standings";
  }
  const problemsHref = contestHref.problem(basePath, contestId);
  return pathname === problemsHref || pathname.startsWith(`${problemsHref}/`) ? "problems" : null;
};

const useTabPillPosition = (
  navRef: RefObject<HTMLElement | null>,
  pillRef: RefObject<HTMLSpanElement | null>,
  activeKey: string,
): { readonly isPillReady: boolean } => {
  const [isReady, setIsReady] = useState(false);

  useLayoutEffect(() => {
    const place = (): void => {
      const nav = navRef.current;
      const pill = pillRef.current;
      if (nav === null || pill === null) {
        return;
      }
      const active = nav.querySelector<HTMLElement>('[aria-current="page"]');
      if (active === null) {
        pill.style.opacity = "0";
        return;
      }
      pill.style.opacity = "1";
      pill.style.translate = `${active.offsetLeft}px 0`;
      pill.style.width = `${active.offsetWidth}px`;
    };

    let isCancelled = false;
    place();
    const syncFonts = async (): Promise<void> => {
      try {
        await document.fonts.ready;
      } catch {
        // Environments without CSS Font Loading API (e.g. JSDOM) already laid out synchronously.
        return;
      }
      if (!isCancelled) {
        place();
      }
    };
    void syncFonts();
    const frameId = requestAnimationFrame(() => {
      setIsReady(true);
    });
    const observer =
      typeof ResizeObserver === "function" && navRef.current !== null
        ? new ResizeObserver(place)
        : null;
    if (observer !== null && navRef.current !== null) {
      observer.observe(navRef.current);
    }
    return () => {
      isCancelled = true;
      cancelAnimationFrame(frameId);
      observer?.disconnect();
    };
  }, [activeKey, navRef, pillRef]);

  return { isPillReady: isReady };
};

// On a phone the row is as tall as a finger needs, 44 px, while the plate under the active section is 32 px.
const PHONE_TAB_ROW = "min-h-11 sm:min-h-10";

const tabClassName = (isActive: boolean): string =>
  `hit-44 relative z-[1] flex ${PHONE_TAB_ROW} items-center justify-center rounded-md px-2 text-footnote whitespace-nowrap no-underline transition-colors sm:px-3 sm:text-subhead ${
    isActive ? "font-semibold text-ink" : "text-muted hover:text-ink"
  }`;

const ContestNavList = ({
  activeSection,
  basePath,
  contestId,
  hasStandings,
}: {
  readonly activeSection: ActiveSection;
  readonly basePath: string;
  readonly contestId: string;
  readonly hasStandings: boolean;
}): JSX.Element => {
  const router = useRouterAdapter();
  const Link = router.Link;
  return (
    <>
      <Link
        {...(activeSection === "problems" && { "aria-current": "page" as const })}
        className={tabClassName(activeSection === "problems")}
        onFocus={preloadMonaco}
        onMouseEnter={preloadMonaco}
        to={contestHref.problem(basePath, contestId)}
      >
        Задачи
      </Link>
      <Link
        {...(activeSection === "runs" && { "aria-current": "page" as const })}
        className={tabClassName(activeSection === "runs")}
        to={contestHref.runs(basePath, contestId)}
      >
        Посылки
      </Link>
      {hasStandings && (
        <Link
          {...(activeSection === "standings" && { "aria-current": "page" as const })}
          className={tabClassName(activeSection === "standings")}
          to={contestHref.standings(basePath, contestId)}
        >
          Результаты
        </Link>
      )}
    </>
  );
};

const useContestNavState = (contestIdProp: string | undefined) => {
  const router = useRouterAdapter();
  const { contestId, contestRef } = useContestRoute(contestIdProp);
  const safeRef = contestRef ?? EMPTY_REF;
  const session = useSession(safeRef);
  const capabilities = useCapabilities(safeRef);
  const hasPublishedTable = session?.standings?.isAvailable !== undefined;
  const availability = useStandingsAvailability(hasPublishedTable ? contestRef : undefined);
  const { pathname } = router.useLocation();

  if (contestId === undefined || session === undefined) {
    return null;
  }

  const hasStandings = hasPublishedTable
    ? availability.data === true || availability.isError
    : capabilities?.standings === true;

  return {
    activeSection: resolveActiveSection(pathname, router.basePath, contestId),
    basePath: router.basePath,
    contestId,
    hasStandings,
    pathname,
  };
};

/** Contest section navigation tabs (Задачи / Посылки / Результаты) for host headers. */
export const ContestNavTabs = ({
  className = "",
  contestId: contestIdProp,
}: ContestNavTabsProps): JSX.Element | null => {
  const state = useContestNavState(contestIdProp);
  const navRef = useRef<HTMLElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const { isPillReady } = useTabPillPosition(
    navRef,
    pillRef,
    state === null ? "empty" : `${state.pathname}:${String(state.hasStandings)}`,
  );

  if (state === null) {
    return null;
  }

  return (
    <nav
      aria-label="Разделы контеста"
      className={`relative flex min-w-0 items-center gap-0.5 sm:gap-1 ${className}`.trim()}
      ref={navRef}
    >
      <span
        aria-hidden="true"
        className="bj-nav-pill max-sm:inset-y-1.5"
        ref={pillRef}
        style={isPillReady ? undefined : { transition: "none" }}
      />
      <ContestNavList
        activeSection={state.activeSection}
        basePath={state.basePath}
        contestId={state.contestId}
        hasStandings={state.hasStandings}
      />
    </nav>
  );
};
