import { type JSX, useState } from "react";

import type { ContestRef, RunDetails, RunId } from "@better-judge/contract";

import { useSession } from "../../../app/contest-app-provider.tsx";
import { isTransitionalVerdict, verdictInfo, VerdictText } from "../../../kit/display/verdict.tsx";
import { ChevronDown } from "../../../kit/primitives/icons.tsx";
import { formatMemoryBytes, formatTimeMs } from "../format.ts";
import { TestDetailBody, type TestWithOptionalData } from "./test-detail-body.tsx";

const canExpandTest = (
  test: TestWithOptionalData,
  protocolDepth: RunDetails["protocolDepth"],
  hasRunTestLoader: boolean,
): boolean =>
  test.comment !== undefined && test.comment.length > 0
    ? true
    : protocolDepth === "testData" && (test.data !== undefined || hasRunTestLoader);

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
      <span className="min-w-0 truncate">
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
      </span>
      <span className="text-right text-muted tabular-nums">{formatTimeMs(test.timeMs)}</span>
      {isPage && (
        <span className="text-right text-muted tabular-nums">
          {formatMemoryBytes(test.memoryBytes)}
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
  contestRef,
  hasAnyExpandable,
  isExpandable,
  isExpanded,
  isLast,
  isPage,
  onToggle,
  protocolDepth,
  runId,
  test,
}: {
  readonly cols: string;
  readonly contestRef: ContestRef;
  readonly hasAnyExpandable: boolean;
  readonly isExpandable: boolean;
  readonly isExpanded: boolean;
  readonly isLast: boolean;
  readonly isPage: boolean;
  readonly onToggle: () => void;
  readonly protocolDepth: RunDetails["protocolDepth"];
  readonly runId: RunId;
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
          className={`not-disabled:hover:bg-wash grid w-full ${cols} items-center gap-2 border-0 bg-transparent text-left ${padClass}`}
          onClick={onToggle}
          type="button"
        >
          {cells}
        </button>
      ) : (
        <div className={`grid ${cols} items-center gap-2 ${padClass}`}>{cells}</div>
      )}
      {isExpanded && (
        <TestDetailBody
          contestRef={contestRef}
          isPage={isPage}
          protocolDepth={protocolDepth}
          runId={runId}
          test={test}
        />
      )}
    </div>
  );
};

const findInitialOpenTest = (
  tests: readonly TestWithOptionalData[],
  protocolDepth: RunDetails["protocolDepth"],
  hasRunTest: boolean,
): null | number => {
  const failed = tests.find(
    (item) => item.verdict.kind !== "OK" && canExpandTest(item, protocolDepth, hasRunTest),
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
  const session = useSession(contestRef);
  const hasRunTest = session?.runTest !== undefined;
  const tests: readonly TestWithOptionalData[] = run.protocolDepth === "verdict" ? [] : run.tests;
  const [selectedTest, setSelectedTest] = useState<null | number>(() =>
    findInitialOpenTest(tests, run.protocolDepth, hasRunTest),
  );

  if (shouldHideProtocol(run, tests.length)) {
    return null;
  }

  const isPage = size === "page";
  const hasAnyExpandable = tests.some((test) => canExpandTest(test, run.protocolDepth, hasRunTest));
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
          const isExpandable = canExpandTest(test, run.protocolDepth, hasRunTest);
          const isExpanded = isExpandable && selectedTest === test.number;
          return (
            <ProtocolRow
              cols={cols}
              contestRef={contestRef}
              hasAnyExpandable={hasAnyExpandable}
              isExpandable={isExpandable}
              isExpanded={isExpanded}
              isLast={index === tests.length - 1}
              isPage={isPage}
              key={test.number}
              onToggle={() => {
                setSelectedTest(isExpanded ? null : test.number);
              }}
              protocolDepth={run.protocolDepth}
              runId={run.id}
              test={test}
            />
          );
        })}
      </div>
    </section>
  );
};
