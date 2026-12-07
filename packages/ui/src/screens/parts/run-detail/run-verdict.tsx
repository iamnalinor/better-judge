import type { JSX } from "react";

import type { RunSummary } from "@better-judge/contract";

import { isTransitionalVerdict, verdictInfo, VerdictText } from "../../../kit/display/verdict.tsx";
import { Spinner } from "../../../kit/primitives/icons.tsx";
import { formatMmSs } from "../format.ts";
import { useNow } from "../use-now.ts";
import { isWaitingVerdict, verdictDetailText, verdictTooltip } from "../verdict-format.ts";

export type RunVerdictProps = {
  readonly run: Pick<
    RunSummary,
    "failedTest" | "passedTests" | "score" | "submittedAt" | "verdict"
  >;
  readonly size: "page" | "panel";
};

const OkBadge = ({ isPage }: { readonly isPage: boolean }): JSX.Element => (
  <span
    className={`flex flex-none items-center justify-center rounded-full bg-ok text-paper ${isPage ? "size-8" : "size-6"}`}
  >
    <svg
      aria-hidden="true"
      fill="none"
      height={isPage ? 18 : 14}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="3"
      viewBox="0 0 24 24"
      width={isPage ? 18 : 14}
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  </span>
);

const TransitionalVerdict = ({
  isPage,
  now,
  run,
}: {
  readonly run: RunVerdictProps["run"];
  readonly isPage: boolean;
  readonly now: number;
}): JSX.Element => {
  const meta = verdictInfo(run.verdict);
  const hasTestNumber = run.passedTests !== undefined && run.verdict.kind === "RUN";
  return (
    <span className="block">
      <span
        className={`flex items-center gap-2.5 text-muted ${isPage ? "text-title3" : "text-body"}`}
      >
        <Spinner size={isPage ? 18 : 15} />
        <span aria-live="polite">{meta.ru}</span>
        {hasTestNumber && (
          <span className="text-faint tabular-nums">тест {run.passedTests + 1}</span>
        )}
        <span
          className={`ml-auto font-normal text-faint tabular-nums ${isPage ? "text-subhead" : "text-footnote"}`}
          title="Прошло с момента отправки"
        >
          {formatMmSs((now - run.submittedAt) / 1000)}
        </span>
      </span>
    </span>
  );
};

/** Verdict headline for a submission; transitional verdicts show a spinner and elapsed timer. */
export const RunVerdict = ({ run, size }: RunVerdictProps): JSX.Element => {
  const isPage = size === "page";
  const isTransitional = isTransitionalVerdict(run.verdict);
  const isWaiting = isWaitingVerdict(run.verdict);
  const now = useNow(isTransitional, 1000);

  if (isTransitional) {
    return <TransitionalVerdict isPage={isPage} now={now} run={run} />;
  }

  const meta = verdictInfo(run.verdict);
  if (isWaiting) {
    return (
      <span aria-live="polite" className="flex flex-col gap-1">
        <span
          className={`font-semibold text-muted ${isPage ? "text-title3 sm:text-headline" : "text-title3"}`}
        >
          {meta.ru}
        </span>
        <span className="text-footnote text-faint">
          Проверка займёт больше времени — статус обновится автоматически.
        </span>
      </span>
    );
  }

  const detail = verdictDetailText(run);
  const textClass = isPage
    ? "text-[22px]/7 font-semibold tracking-[-0.01em] sm:text-headline"
    : "text-title3 font-semibold tracking-[-0.01em]";

  return (
    <span aria-live="polite" className="block">
      <span className="bj-fade-in flex items-center gap-2.5">
        {run.verdict.kind === "OK" && <OkBadge isPage={isPage} />}
        <span className={textClass} title={verdictTooltip(run)}>
          <VerdictText variant="head" verdict={run.verdict}>
            {meta.en}
          </VerdictText>
          {detail !== null && <span className="font-normal text-ink"> · {detail}</span>}
        </span>
      </span>
    </span>
  );
};
