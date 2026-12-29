import type { ReactNode } from "react";

import type { ContestStatus } from "@better-judge/contract";

import {
  AccountMenu,
  BrandMark,
  BrandWordmark,
  ConnectionBanner,
  contestHref,
  ContestNavTabs,
  ContestProgressBadge,
  DeadlineBadge,
  FadingText,
  LAYOUT_EDGE,
  preloadMonaco,
  useAccountUser,
  useCatalogQuery,
  useContestApp,
  useContestStatusQuery,
  useMessages,
  useRouterAdapter,
} from "@better-judge/ui";

import { LanguageSwitcher } from "./language.tsx";
import { ThemeToggle } from "./theme-toggle.tsx";

export const LoginHeader = () => (
  <header className="@container border-b border-rule" data-site-header="">
    <div className={`${LAYOUT_EDGE} flex min-h-15 items-center py-2`}>
      <span className="flex min-h-11 items-center gap-2 text-[18px] leading-none font-bold tracking-[-0.01em]">
        <BrandMark />
        <span className="sr-only @min-[22rem]:not-sr-only @min-[22rem]:whitespace-nowrap">
          <BrandWordmark />
        </span>
      </span>
      <div className="flex-1" />
      <div className="flex items-center gap-2">
        <LanguageSwitcher />
        <ThemeToggle />
      </div>
    </div>
  </header>
);

type HeaderBarProps = {
  readonly contestId: string | undefined;
  /** Course name of the contest. By default the header shows the title from the judge. */
  readonly contestTitle?: string | undefined;
  /** Link to the original site next to the account. */
  readonly siteLink?: ReactNode;
};

/** A failed catalog still has a destination: the list shows its error and the retry action. */
const useHasCatalogLink = (): boolean => {
  const app = useContestApp();
  const user = useAccountUser();
  const isEnabled = app.account === undefined || user !== undefined;
  const { data, isError } = useCatalogQuery(isEnabled);
  return isEnabled && (isError || (data?.available === true && data.contests.length > 0));
};

const BRAND =
  "relative flex min-h-11 flex-none items-center gap-2 text-[18px] leading-none font-bold tracking-[-0.01em] text-ink";

/** The logo leads to the list of contests, if there is one. */
const Brand = ({ compact }: { readonly compact: boolean }) => {
  const m = useMessages();
  const router = useRouterAdapter();
  const Link = router.Link;
  const hasLink = useHasCatalogLink();
  const content = (
    <>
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
    </>
  );
  return hasLink ? (
    <Link
      className={`quiet hit-44 ${BRAND}`}
      title={m.allContests}
      to={contestHref.list(router.basePath)}
    >
      {content}
    </Link>
  ) : (
    <span className={BRAND}>{content}</span>
  );
};

const ContestLink = ({
  contestId,
  status: { problems },
  title,
}: {
  readonly contestId: string;
  readonly status: ContestStatus;
  readonly title: string;
}) => {
  const router = useRouterAdapter();
  const Link = router.Link;

  return (
    <>
      <span aria-hidden="true" className="hidden text-faint lg:inline">
        /
      </span>
      <span className="flex min-w-0 items-baseline gap-2 text-subhead">
        <Link
          className="flex min-w-0 items-baseline gap-2 rounded-md transition-opacity hover:opacity-75"
          onFocus={preloadMonaco}
          onMouseEnter={preloadMonaco}
          title={title}
          to={
            problems.length === 0
              ? contestHref.runs(router.basePath, contestId)
              : contestHref.problem(router.basePath, contestId)
          }
        >
          <span className="hidden font-semibold text-muted lg:inline">{contestId}</span>
          <FadingText className="min-w-0 text-ink">{title}</FadingText>
        </Link>
        <ContestProgressBadge contestId={contestId} />
      </span>
    </>
  );
};

export const HeaderBar = ({ contestId, contestTitle, siteLink }: HeaderBarProps) => {
  const contestProps = contestId === undefined ? {} : { contestId };

  const app = useContestApp();
  const status = useContestStatusQuery(
    contestId === undefined ? undefined : { instance: app.instance, contestId },
  ).data;

  return (
    <header
      className="@container sticky top-0 z-30 border-b border-rule bg-paper"
      data-site-header=""
    >
      <ConnectionBanner />
      <div
        className={`${LAYOUT_EDGE} grid min-h-15 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-2 sm:gap-x-4 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:gap-x-6 xl:grid-cols-[minmax(0,1fr)_auto_minmax(max-content,1fr)]`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <Brand compact={contestId !== undefined} />
          {status !== undefined && contestId !== undefined && (
            <ContestLink
              contestId={contestId}
              status={status}
              title={contestTitle ?? status.title}
            />
          )}
        </div>
        {status !== undefined && (
          <div className="col-span-2 row-start-2 flex min-w-0 items-center md:contents">
            <ContestNavTabs
              className="-ml-2 scrollbar-none overflow-x-auto overflow-y-hidden sm:-ml-3 md:col-start-2 md:row-start-1 md:ml-0 md:overflow-visible"
              {...contestProps}
            />
          </div>
        )}
        <div className="contents xl:col-start-3 xl:row-start-1 xl:flex xl:items-center xl:gap-x-5 xl:justify-self-end">
          <DeadlineBadge className="col-span-full flex pb-1 xl:pb-0" {...contestProps} />
          <div className="col-start-2 row-start-1 flex items-center gap-2 justify-self-end md:col-start-3">
            {siteLink}
            <AccountMenu {...contestProps} />
            <LanguageSwitcher />
            <ThemeToggle />
          </div>
        </div>
      </div>
    </header>
  );
};
