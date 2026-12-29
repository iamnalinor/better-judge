import { type JSX, useState } from "react";

import type { ContestRef, RunDetails } from "@better-judge/contract";

import { useMessages } from "../../../i18n/messages.ts";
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

const protocolColumns = (
  tests: readonly TestWithOptionalData[],
  isPage: boolean,
  hasExpander: boolean,
) => {
  const hasTime = tests.some((test) => test.timeMs !== undefined);
  const hasMemory = isPage && tests.some((test) => test.memoryBytes !== undefined);
  const gridTemplateColumns = [
    isPage ? "52px" : "36px",
    "minmax(0, 1fr)",
    hasTime && (isPage ? "76px" : "56px"),
    hasMemory && "80px",
    hasExpander && (isPage ? "28px" : "24px"),
  ]
    .filter(Boolean)
    .join(" ");
  return { hasTime, hasMemory, hasExpander, style: { gridTemplateColumns } };
};

const ProtocolRowCells = ({
  columns,
  isExpandable,
  isExpanded,
  isPage,
  test,
}: {
  readonly columns: ReturnType<typeof protocolColumns>;
  readonly isExpandable: boolean;
  readonly isExpanded: boolean;
  readonly isPage: boolean;
  readonly test: TestWithOptionalData;
}): JSX.Element => {
  const m = useMessages();
  const meta = verdictInfo(test.verdict, m);
  return (
    <>
      <span className="font-semibold text-muted tabular-nums">{test.number}</span>
      <FadingText className="min-w-0">
        <VerdictText title={meta.label} variant="plain" verdict={test.verdict}>
          {isPage ? (
            <>
              <span className="sm:hidden">{meta.code}</span>
              <span className="hidden sm:inline">{meta.label}</span>
            </>
          ) : (
            meta.code
          )}
        </VerdictText>
      </FadingText>
      {columns.hasTime && (
        <span className="min-w-0 text-right text-muted tabular-nums">
          <FadingText className="min-w-0">{formatTimeMs(test.timeMs, m)}</FadingText>
        </span>
      )}
      {columns.hasMemory && (
        <span className="min-w-0 text-right text-muted tabular-nums">
          <FadingText className="min-w-0">{formatMemoryBytes(test.memoryBytes, m)}</FadingText>
        </span>
      )}
      {columns.hasExpander && (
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
  columns,
  isExpandable,
  isExpanded,
  isLast,
  isPage,
  onToggle,
  streamModel,
  test,
}: {
  readonly columns: ReturnType<typeof protocolColumns>;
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
      columns={columns}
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
          className={`grid w-full items-center gap-2 border-0 bg-transparent text-left not-disabled:hover:bg-wash ${padClass}`}
          onClick={onToggle}
          style={columns.style}
          type="button"
        >
          {cells}
        </button>
      ) : (
        <div className={`grid items-center gap-2 ${padClass}`} style={columns.style}>
          {cells}
        </div>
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
  const m = useMessages();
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
  const columns = protocolColumns(tests, isPage, hasAnyExpandable);
  const headingClass = isPage
    ? "m-0 mb-3 text-body font-semibold"
    : "m-0 mb-2 text-footnote font-semibold text-muted";

  return (
    <section>
      <h2 className={headingClass}>{m.report}</h2>
      <div className="overflow-hidden rounded-md border border-rule bg-card">
        <div
          className={`grid items-center gap-2 border-b border-rule bg-wash2 text-caption font-semibold text-faint ${isPage ? "px-3.5 py-2" : "px-3 py-1.5"}`}
          style={columns.style}
        >
          <span>{m.numberSign}</span>
          <span>{m.verdict}</span>
          {columns.hasTime && <span className="text-right">{m.time}</span>}
          {columns.hasMemory && <span className="text-right">{m.memory}</span>}
          {columns.hasExpander && <span aria-hidden="true" />}
        </div>
        {tests.map((test, index) => {
          const isExpandable = canExpandTest(test, run.protocolDepth);
          const isExpanded = isExpandable && selectedTest === test.number;
          return (
            <ProtocolRow
              columns={columns}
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
