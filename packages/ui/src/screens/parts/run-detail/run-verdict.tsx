import { type JSX, useState } from "react";

import type { RunSummary } from "@better-judge/contract";

import { OkBadge } from "../../../kit/display/ok-badge.tsx";
import { isTransitionalVerdict, verdictInfo, VerdictText } from "../../../kit/display/verdict.tsx";
import { Spinner } from "../../../kit/primitives/icons.tsx";
import { formatMmSs } from "../format.ts";
import { useNow } from "../use-now.ts";
import { isWaitingVerdict, verdictDetailText, verdictTooltip } from "../verdict-format.ts";

export type RunVerdictProps = {
  readonly run: Pick<
    RunSummary,
    "failedTest" | "passedTests" | "score" | "showScores" | "submittedAt" | "verdict"
  >;
  readonly size: "page" | "panel";
  readonly clockOffsetMs?: number;
};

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

/** A verdict that arrives while the run is on screen draws its check once; an old OK stays still. */
const useIsFreshOk = (isTransitional: boolean, isOk: boolean): boolean => {
  const [wasTransitional, setWasTransitional] = useState(isTransitional);
  if (isTransitional && !wasTransitional) {
    setWasTransitional(true);
  }
  return wasTransitional && isOk;
};

/** Verdict headline for a submission; transitional verdicts show a spinner and elapsed timer. */
export const RunVerdict = ({ clockOffsetMs = 0, run, size }: RunVerdictProps): JSX.Element => {
  const isPage = size === "page";
  const isTransitional = isTransitionalVerdict(run.verdict);
  const isWaiting = isWaitingVerdict(run.verdict);
  const now = useNow(isTransitional, 1000) + clockOffsetMs;
  // A verdict that arrives while the run is on screen draws its check once; an old OK stays still.
  const isFresh = useIsFreshOk(isTransitional, run.verdict.kind === "OK");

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
          {meta.en}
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
      <span className="arrive bj-fade-in flex items-center gap-2.5" key={run.verdict.kind}>
        {run.verdict.kind === "OK" && <OkBadge isFresh={isFresh} isPage={isPage} />}
        <span className={textClass} title={verdictTooltip(run)}>
          <VerdictText variant="head" verdict={run.verdict}>
            {meta.en}
          </VerdictText>
          {detail !== null && (
            <span className="verdict-detail font-normal text-ink"> · {detail}</span>
          )}
        </span>
      </span>
    </span>
  );
};
