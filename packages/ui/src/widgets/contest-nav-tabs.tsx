import { type JSX, type RefObject, useLayoutEffect, useRef, useState } from "react";

import type { ContestRef, ContestSession } from "@better-judge/contract";

import { useCapabilities, useRouterAdapter, useSession } from "../app/contest-app-provider.tsx";
import { preloadMonaco } from "../editor/monaco-loader.ts";
import { useMessages } from "../i18n/messages.ts";
import { contestHref } from "../router/paths.ts";
import { questionsLabel, useClarsQuery } from "../screens/parts/clars-query.ts";
import { useStandingsAvailability } from "../screens/parts/session-queries.ts";
import { useContestRoute } from "../screens/parts/use-contest-route.ts";

export type ContestNavTabsProps = {
  readonly contestId?: string;
  readonly className?: string;
};

type ActiveSection = "problems" | "questions" | "runs" | "standings" | null;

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
  if (pathname === contestHref.questions(basePath, contestId)) {
    return "questions";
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

type QuestionsSection = {
  readonly label: string;
  readonly unreadCount: number;
  /** The first message has just arrived, so the tab enters in front of the participant. */
  readonly isAppearing: boolean;
};

const QuestionsTab = ({
  href,
  isActive,
  section: { isAppearing, label, unreadCount },
}: {
  readonly href: string;
  readonly isActive: boolean;
  readonly section: QuestionsSection;
}): JSX.Element => {
  const m = useMessages();
  const router = useRouterAdapter();
  const Link = router.Link;
  return (
    <span className={isAppearing ? "bj-tab-appear" : undefined}>
      <Link
        {...(isActive && { "aria-current": "page" as const })}
        className={`${tabClassName(isActive)} gap-1.5`}
        to={href}
      >
        {label}
        {unreadCount > 0 && (
          <span
            aria-label={m.unread(unreadCount)}
            className="bj-fade-in flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-mark px-1.5 text-caption font-semibold text-white"
            role="img"
          >
            {unreadCount}
          </span>
        )}
      </Link>
    </span>
  );
};

const ContestNavList = ({
  activeSection,
  basePath,
  contestId,
  hasStandings,
  questions,
}: {
  readonly activeSection: ActiveSection;
  readonly basePath: string;
  readonly contestId: string;
  readonly hasStandings: boolean;
  readonly questions: QuestionsSection | undefined;
}): JSX.Element => {
  const m = useMessages();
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
        {m.problems}
      </Link>
      <Link
        {...(activeSection === "runs" && { "aria-current": "page" as const })}
        className={tabClassName(activeSection === "runs")}
        to={contestHref.runs(basePath, contestId)}
      >
        {m.submissions}
      </Link>
      {hasStandings && (
        <Link
          {...(activeSection === "standings" && { "aria-current": "page" as const })}
          className={tabClassName(activeSection === "standings")}
          to={contestHref.standings(basePath, contestId)}
        >
          {m.standings}
        </Link>
      )}
      {questions !== undefined && (
        <QuestionsTab
          href={contestHref.questions(basePath, contestId)}
          isActive={activeSection === "questions"}
          section={questions}
        />
      )}
    </>
  );
};

const useEmptyScope = (scope: string) => {
  const [emptyScope, setEmptyScope] = useState<string>();
  if (emptyScope !== undefined && emptyScope !== scope) {
    setEmptyScope(undefined);
  }
  return { emptyScope, setEmptyScope };
};

/** The section exists once there is something in it, or while its first load failed so retry stays reachable. */
const useQuestionsSection = (
  contestRef: ContestRef | undefined,
  session: ContestSession | undefined,
): QuestionsSection | undefined => {
  const isAvailable = useCapabilities(contestRef)?.clars === true;
  const { data, error } = useClarsQuery(contestRef);
  const scope = JSON.stringify([contestRef, session?.user.id]);
  const { emptyScope, setEmptyScope } = useEmptyScope(scope);
  const m = useMessages();
  if (!isAvailable) {
    return undefined;
  }
  if (data === undefined) {
    return error === null ? undefined : { label: m.questions, unreadCount: 0, isAppearing: false };
  }
  if (data.messages.length === 0) {
    if (emptyScope !== scope) {
      setEmptyScope(scope);
    }
    return undefined;
  }
  return {
    label: questionsLabel(data, m),
    unreadCount: data.messages.filter(({ isUnread }) => isUnread).length,
    isAppearing: emptyScope === scope,
  };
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
  const questions = useQuestionsSection(contestRef, session);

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
    questions,
  };
};

/** Contest section navigation tabs (Задачи / Посылки / Результаты / Вопросы) for host headers. */
export const ContestNavTabs = ({
  className = "",
  contestId: contestIdProp,
}: ContestNavTabsProps): JSX.Element | null => {
  const m = useMessages();
  const state = useContestNavState(contestIdProp);
  const navRef = useRef<HTMLElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const { isPillReady } = useTabPillPosition(
    navRef,
    pillRef,
    state === null
      ? "empty"
      : `${m.locale}:${state.pathname}:${String(state.hasStandings)}:${state.questions?.label ?? ""}:${String(state.questions?.unreadCount ?? 0)}`,
  );

  if (state === null) {
    return null;
  }

  return (
    <nav
      aria-label={m.sections}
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
        questions={state.questions}
      />
    </nav>
  );
};
