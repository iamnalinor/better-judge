import { type JSX, useEffect, useRef, useState } from "react";

import type { ContestRef, ContestSummary, DeadlineNote } from "@better-judge/contract";

import type { ContestPreview } from "./use-account-previews.ts";

import { useAccountUser, useRouterAdapter, useSession } from "../../app/contest-app-provider.tsx";
import { preloadMonaco } from "../../editor/monaco-loader.ts";
import { CONTEST_ROW_COLS } from "../../kit/feedback/skeletons.tsx";
import { contestHref } from "../../router/paths.ts";
import { CopyIcon } from "../parts/copy-icon.tsx";
import { formatInlineError } from "../parts/error-view.ts";
import { buildQueryHref } from "../parts/route-params.ts";
import { useContestStatusQuery, useRunsQuery } from "../parts/session-queries.ts";
import { ContestProgress } from "./contest-problem-chip.tsx";
import {
  compareContestIds,
  type ContestPhase,
  contestPhase,
  ContestTime,
  displayDeadline,
} from "./contest-timing.tsx";

const PREVIEW_WAIT_TIMEOUT_MS = 3500;
const PENDING_PREVIEW: ContestPreview = {
  data: undefined,
  error: null,
  isError: false,
  isFetching: true,
};

const useContestRowData = (ref: ContestRef, preview: ContestPreview | undefined) => {
  const router = useRouterAdapter();
  const session = useSession(ref);
  const accountUser = useAccountUser();
  const sessionHref = contestHref.problem(router.basePath, ref.contestId);
  const href =
    session === undefined && accountUser === undefined
      ? buildQueryHref(
          contestHref.login(router.basePath),
          new URLSearchParams({ contestId: ref.contestId, next: sessionHref }),
        )
      : sessionHref;
  const legacyRef = preview === undefined ? ref : undefined;
  const status = useContestStatusQuery(legacyRef).data;
  const runs = useRunsQuery(legacyRef).data;
  return { href, status: preview?.data?.status ?? status, runs: preview?.data?.runs ?? runs };
};

const ContestProgressError = ({ error }: { readonly error: unknown }): JSX.Element => {
  const reason = formatInlineError(error);
  const errorRef = useRef<HTMLSpanElement>(null);
  return (
    <div className="col-span-2 col-start-2 row-start-2 flex min-w-0 items-center gap-2 px-3 text-footnote text-muted md:col-start-3 md:row-start-1">
      <span className="min-w-0 wrap-break-word" ref={errorRef} role="alert">
        {reason}
      </span>
      <span className="relative z-10 shrink-0">
        <CopyIcon compact copySource={errorRef} text={reason} title="Скопировать ошибку" />
      </span>
    </div>
  );
};

const ContestRow = ({
  isLoading,
  hideDeadlines,
  contest,
  deadline,
  endsAt,
  now,
  phase,
  preview,
}: {
  readonly contest: ContestSummary;
  readonly hideDeadlines: boolean;
  readonly isLoading: boolean;
  readonly deadline: DeadlineNote | undefined;
  readonly endsAt: number | undefined;
  readonly phase: ContestPhase;
  readonly now: number;
  readonly preview: ContestPreview | undefined;
}): JSX.Element => {
  const router = useRouterAdapter();
  const Link = router.Link;
  const { href, status, runs } = useContestRowData(contest.ref, preview);

  return (
    <div
      className={`bj-row relative ${CONTEST_ROW_COLS} items-center border-b border-rule py-3 text-subhead md:py-3.5 md:text-body`}
    >
      <span className="row-span-3 self-start px-3 pt-px font-semibold text-muted md:row-span-1 md:self-center md:pt-0">
        {contest.ref.contestId}
      </span>
      <Link
        className={`min-w-0 px-3 after:absolute after:inset-0 md:line-clamp-2 ${phase === "closed" ? "text-muted" : "text-ink"}`}
        onFocus={preloadMonaco}
        onMouseEnter={preloadMonaco}
        title={contest.title}
        to={href}
      >
        {contest.title}
      </Link>

      {preview?.isError === true ? (
        <ContestProgressError error={preview.error} />
      ) : (
        <ContestProgress
          contestRef={contest.ref}
          isLoading={isLoading}
          phase={phase}
          runs={runs}
          status={status}
        />
      )}
      <ContestTime
        deadline={hideDeadlines ? undefined : deadline}
        endsAt={hideDeadlines ? undefined : endsAt}
        isLoading={isLoading}
        now={now}
        phase={phase}
        publication={hideDeadlines ? undefined : preview?.data?.publication}
      />
    </div>
  );
};

const TableHeader = (): JSX.Element => (
  <div
    className={`${CONTEST_ROW_COLS} hidden border-b border-[color-mix(in_srgb,var(--ink)_40%,transparent)] text-footnote font-semibold text-muted md:grid`}
  >
    <span className="px-3 py-2.5">№</span>
    <span className="px-3 py-2.5">Контест</span>
    <span className="px-3 py-2.5 md:col-start-3">Задачи</span>
    <span className="px-3 py-2.5 text-right md:col-start-4 md:row-start-1">Результат</span>
    <span className="px-3 py-2.5 text-right">Дедлайн</span>
  </div>
);

const resolveRowPreview = (
  rawPreview: ContestPreview | undefined,
  isHoldAll: boolean,
): { readonly isLoading: boolean; readonly preview: ContestPreview | undefined } => {
  const isRowPending =
    rawPreview !== undefined && rawPreview.data === undefined && !rawPreview.isError;
  return {
    isLoading: isHoldAll || isRowPending,
    preview: isHoldAll ? PENDING_PREVIEW : rawPreview,
  };
};

const buildContestRow = (
  contest: ContestSummary,
  {
    isHoldAll,
    now,
    previews,
  }: {
    readonly isHoldAll: boolean;
    readonly now: number;
    readonly previews: ReadonlyMap<string, ContestPreview>;
  },
) => {
  const { isLoading, preview } = resolveRowPreview(previews.get(contest.ref.contestId), isHoldAll);
  const summary = { ...contest, ...preview?.data?.status };
  const deadline = displayDeadline(preview?.data?.deadlines ?? [], now);
  const endsAt = deadline?.at ?? summary.endsAt;
  const phase = contestPhase(summary, now, previews.size === 0 ? "open" : "unknown");
  return { contest, deadline, endsAt, phase, preview, isLoading };
};

export const ContestsTable = ({
  contests,
  hideDeadlines = false,
  now,
  previews,
}: {
  readonly previews: ReadonlyMap<string, ContestPreview>;
  readonly contests: readonly ContestSummary[];
  readonly hideDeadlines?: boolean;
  readonly now: number;
}): JSX.Element => {
  const hasPending = [...previews.values()].some((row) => row.data === undefined && !row.isError);
  const [waitExpired, setWaitExpired] = useState(false);
  if (!hasPending && waitExpired) {
    setWaitExpired(false);
  }

  useEffect(() => {
    if (!hasPending) {
      return;
    }
    const timer = setTimeout(() => {
      setWaitExpired(true);
    }, PREVIEW_WAIT_TIMEOUT_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [hasPending]);

  // Keep placeholders together briefly, then reveal ready rows individually if one contest hangs.
  const isHoldAll = hasPending && !waitExpired;
  const ordered = contests
    .map((contest) => buildContestRow(contest, { isHoldAll, now, previews }))
    .toSorted((a, b) => compareContestIds(a.contest.ref.contestId, b.contest.ref.contestId));

  return (
    <section>
      <TableHeader />
      {ordered.map(({ contest, deadline, endsAt, isLoading, phase, preview }) => (
        <ContestRow
          contest={contest}
          deadline={deadline}
          endsAt={endsAt}
          hideDeadlines={hideDeadlines}
          isLoading={isLoading}
          key={contest.ref.contestId}
          now={now}
          phase={phase}
          preview={preview}
        />
      ))}
    </section>
  );
};
