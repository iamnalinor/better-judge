import { type JSX, useState } from "react";

import type { ContestRef, RunDetails } from "@better-judge/contract";

import { FadingText } from "../../../kit/display/fading-text.tsx";
import { isTransitionalVerdict, verdictInfo, VerdictText } from "../../../kit/display/verdict.tsx";
import { ChevronDown } from "../../../kit/primitives/icons.tsx";
import { formatMemoryBytes, formatTimeMs } from "../format.ts";
import { TestDetailBody, type TestWithOptionalData } from "./test-detail-body.tsx";
import { type TestStreamViewModel, useRunTestStreams } from "./test-streams.ts";

const canExpandTest = (
  test: TestWithOptionalData,
  protocolDepth: RunDetails["protocolDepth"],
): boolean =>
  (test.comment !== undefined && test.comment.length > 0) ||
  (protocolDepth === "testData" && Object.keys(test.data ?? {}).length > 0);

const gridColsClass = (isPage: boolean, hasAnyExpandable: boolean): string => {
  if (isPage) {
    return hasAnyExpandable
      ? "grid-cols-[52px_minmax(0,1fr)_76px_80px_28px]"
      : "grid-cols-[52px_minmax(0,1fr)_76px_80px]";
  }
  return hasAnyExpandable
    ? "grid-cols-[36px_minmax(0,1fr)_56px_24px]"
    : "grid-cols-[36px_minmax(0,1fr)_56px]";
};

const ProtocolRowCells = ({
  hasAnyExpandable,
  isExpandable,
  isExpanded,
  isPage,
  test,
}: {
  readonly hasAnyExpandable: boolean;
  readonly isExpandable: boolean;
  readonly isExpanded: boolean;
  readonly isPage: boolean;
  readonly test: TestWithOptionalData;
}): JSX.Element => {
  const meta = verdictInfo(test.verdict);
  return (
    <>
      <span className="font-semibold text-muted tabular-nums">{test.number}</span>
      <FadingText className="min-w-0">
        <VerdictText title={meta.ru} variant="plain" verdict={test.verdict}>
          {isPage ? (
            <>
              <span className="sm:hidden">{meta.code}</span>
              <span className="hidden sm:inline">{meta.en}</span>
            </>
          ) : (
            meta.code
          )}
        </VerdictText>
      </FadingText>
      <span className="min-w-0 text-right text-muted tabular-nums">
        <FadingText className="min-w-0">{formatTimeMs(test.timeMs)}</FadingText>
      </span>
      {isPage && (
        <span className="min-w-0 text-right text-muted tabular-nums">
          <FadingText className="min-w-0">{formatMemoryBytes(test.memoryBytes)}</FadingText>
        </span>
      )}
      {hasAnyExpandable && (
        <span className="flex items-center justify-end text-faint">
          {isExpandable && (
            <ChevronDown
              className={`transition-transform duration-150 ${isExpanded ? "rotate-180 text-ink" : ""}`}
              size={14}
            />
          )}
        </span>
      )}
    </>
  );
};

const ProtocolRow = ({
  cols,
  hasAnyExpandable,
  isExpandable,
  isExpanded,
  isLast,
  isPage,
  onToggle,
  streamModel,
  test,
}: {
  readonly cols: string;
  readonly hasAnyExpandable: boolean;
  readonly isExpandable: boolean;
  readonly isExpanded: boolean;
  readonly isLast: boolean;
  readonly isPage: boolean;
  readonly onToggle: () => void;
  readonly streamModel?: TestStreamViewModel;
  readonly test: TestWithOptionalData;
}): JSX.Element => {
  const padClass = isPage ? "px-3.5 py-2.5 text-footnote" : "px-3 py-2 text-footnote";
  const cells = (
    <ProtocolRowCells
      hasAnyExpandable={hasAnyExpandable}
      isExpandable={isExpandable}
      isExpanded={isExpanded}
      isPage={isPage}
      test={test}
    />
  );
  return (
    <div className={isLast ? "" : "border-b border-rule"}>
      {isExpandable ? (
        <button
          aria-expanded={isExpanded}
          className={`grid w-full not-disabled:hover:bg-wash ${cols} items-center gap-2 border-0 bg-transparent text-left ${padClass}`}
          onClick={onToggle}
          type="button"
        >
          {cells}
        </button>
      ) : (
        <div className={`grid ${cols} items-center gap-2 ${padClass}`}>{cells}</div>
      )}
      {isExpanded && streamModel !== undefined && (
        <TestDetailBody isPage={isPage} streamModel={streamModel} test={test} />
      )}
    </div>
  );
};

const findInitialOpenTest = (
  tests: readonly TestWithOptionalData[],
  protocolDepth: RunDetails["protocolDepth"],
): null | number => {
  const failed = tests.find(
    (item) => item.verdict.kind !== "OK" && canExpandTest(item, protocolDepth),
  );
  return failed?.number ?? null;
};

const shouldHideProtocol = (run: RunDetails, testsCount: number): boolean =>
  run.protocolDepth === "verdict" ||
  isTransitionalVerdict(run.verdict) ||
  run.verdict.kind === "CE" ||
  testsCount === 0;

export type ProtocolSectionProps = {
  readonly contestRef: ContestRef;
  readonly run: RunDetails;
  readonly size: "page" | "panel";
};

/** Testing protocol table driven strictly by `session.protocolDepth` / `run.protocolDepth`. */
export const ProtocolSection = ({
  contestRef,
  run,
  size,
}: ProtocolSectionProps): JSX.Element | null => {
  const tests: readonly TestWithOptionalData[] = run.protocolDepth === "verdict" ? [] : run.tests;
  const [selection, setSelection] = useState<null | number | undefined>(undefined);
  const selectedTest =
    selection === undefined ? findInitialOpenTest(tests, run.protocolDepth) : selection;

  const isPage = size === "page";
  const resolveStreams = useRunTestStreams({
    contestRef,
    isPage,
    protocolDepth: run.protocolDepth,
    runId: run.id,
  });

  if (shouldHideProtocol(run, tests.length)) {
    return null;
  }

  const hasAnyExpandable = tests.some((test) => canExpandTest(test, run.protocolDepth));
  const cols = gridColsClass(isPage, hasAnyExpandable);
  const headingClass = isPage
    ? "m-0 mb-3 text-body font-semibold"
    : "m-0 mb-2 text-footnote font-semibold text-muted";

  return (
    <section>
      <h2 className={headingClass}>Протокол тестирования</h2>
      <div className="overflow-hidden rounded-md border border-rule bg-card">
        <div
          className={`grid ${cols} items-center gap-2 border-b border-rule bg-wash2 text-caption font-semibold text-faint ${isPage ? "px-3.5 py-2" : "px-3 py-1.5"}`}
        >
          <span>№</span>
          <span>Вердикт</span>
          <span className="text-right">Время</span>
          {isPage && <span className="text-right">Память</span>}
          {hasAnyExpandable && <span aria-hidden="true" />}
        </div>
        {tests.map((test, index) => {
          const isExpandable = canExpandTest(test, run.protocolDepth);
          const isExpanded = isExpandable && selectedTest === test.number;
          return (
            <ProtocolRow
              cols={cols}
              hasAnyExpandable={hasAnyExpandable}
              isExpandable={isExpandable}
              isExpanded={isExpanded}
              isLast={index === tests.length - 1}
              isPage={isPage}
              key={test.number}
              onToggle={() => {
                setSelection(isExpanded ? null : test.number);
              }}
              {...(isExpanded && { streamModel: resolveStreams(test) })}
              test={test}
            />
          );
        })}
      </div>
    </section>
  );
};
