import { type Context, createContext, type JSX, useContext, useRef, useState } from "react";

import {
  type LocalRunSummary,
  type LocalTest,
  type LocalTestResult,
  type RunReport,
  summarizeLocalRun,
} from "@better-judge/contract";

import { type Messages, useMessages } from "../i18n/messages.ts";
import { DataCells, type TestDataCellInput } from "../kit/display/data-cells.tsx";
import { VerdictText } from "../kit/display/verdict.tsx";
import { CheckboxToggle } from "../kit/primitives/checkbox-toggle.tsx";
import { CopyIcon } from "../screens/parts/copy-icon.tsx";
import { localDiagnostic } from "./diagnostic.ts";
import { DiffView } from "./diff-view.tsx";
import { withoutFinalNewline } from "./diff.ts";
import { formatTestLabel } from "./local-run-model.ts";

export type LocalRunResultProps = {
  readonly report: RunReport;
  readonly submittedTests: readonly LocalTest[];
};

type FailureVerdict = "ML" | "RT" | "TL" | "WA";

const crashOutcome = (m: Messages) => ({
  OK: m.expectedCrash,
  WA: m.unexpectedSuccess,
  RT: null,
  ML: m.memoryExceeded,
  TL: null,
});

const failureOf = (test: LocalTestResult): FailureVerdict | undefined =>
  test.verdict === "OK" || test.verdict === "unchecked" ? undefined : test.verdict;

/** Keep any output received before a failure, without grading partial data. */
const cellDataOf = (test: LocalTestResult, input: string): TestDataCellInput => {
  return {
    input,
    got: withoutFinalNewline(test.stdout),
    ...(test.expected !== undefined && { expected: withoutFinalNewline(test.expected) }),
    isComparisonIncomplete: test.verdict === "RT" || test.verdict === "TL" || test.verdict === "ML",
  };
};

const LocalStderr = ({ test }: { readonly test: LocalTestResult }): JSX.Element | null => {
  const m = useMessages();
  const isError =
    test.verdict === "RT" ||
    test.verdict === "ML" ||
    ("expectCrash" in test && (test.crashed === true || test.verdict === "OK"));
  const textRef = useRef<HTMLPreElement>(null);
  const text = localDiagnostic(test, m);
  if (text === "") {
    return null;
  }
  const title = isError ? m.error : m.diagnostics;
  return (
    <div className="min-w-0">
      <div className="mb-1.5 flex items-center justify-between gap-2 text-caption text-faint">
        <span className={isError ? "text-bad" : undefined}>{title}</span>
        <CopyIcon
          compact
          copySource={textRef}
          text={text}
          title={isError ? m.copyError : m.copyDiagnostics}
        />
      </div>
      <pre
        aria-label={title}
        className="m-0 max-h-56 overflow-auto rounded-md bg-wash2 px-3 py-2 font-mono text-caption wrap-break-word whitespace-pre-wrap"
        ref={textRef}
        role="region"
      >
        {text}
      </pre>
    </div>
  );
};

const SummaryLine = ({
  summary,
  uncheckedCount,
}: {
  readonly summary: LocalRunSummary;
  readonly uncheckedCount: number;
}): JSX.Element | null => {
  const m = useMessages();
  const uncheckedNote =
    uncheckedCount > 0 ? (
      <span className="text-footnote text-muted">{m.uncheckedTests(uncheckedCount)}</span>
    ) : null;
  switch (summary.kind) {
    case "CE": {
      return null;
    }
    case "executed": {
      return <span className="text-body font-semibold">{m.ran}</span>;
    }
    case "ok": {
      return (
        <span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <VerdictText
            className="text-title3 font-semibold tracking-[-0.01em]"
            variant="head"
            verdict={{ kind: "OK" }}
          >
            OK
          </VerdictText>
          {uncheckedNote}
        </span>
      );
    }
    case "partial": {
      return (
        <span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <span className="text-body font-semibold tabular-nums">
            {m.testsPassed(summary.passed, summary.total)}
          </span>
          {uncheckedNote}
        </span>
      );
    }
  }
};

const pillTone = (test: LocalTestResult): string => {
  if (failureOf(test) !== undefined) {
    return "bj-tone-bad";
  }
  return test.verdict === "OK" ? "bj-tone-ok" : "bg-wash text-ink";
};

const TestPillBar = ({
  canDiff,
  currentId,
  onSelect,
  onToggleDiff,
  showDiff,
  tests,
}: {
  readonly canDiff: boolean;
  readonly currentId: string;
  readonly onSelect: (id: string) => void;
  readonly onToggleDiff: (isChecked: boolean) => void;
  readonly showDiff: boolean;
  readonly tests: readonly LocalTestResult[];
}): JSX.Element => {
  const m = useMessages();
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {tests.map((test, index) => {
        const failure = failureOf(test);
        return (
          <button
            aria-pressed={test.id === currentId}
            className={`bj-press hit-44 relative h-8 rounded-md border px-2.5 text-footnote ${pillTone(test)} ${test.id === currentId ? "border-current" : "border-transparent"}`}
            key={test.id}
            onClick={() => {
              onSelect(test.id);
            }}
            type="button"
          >
            {formatTestLabel(index, m)}
            {failure !== undefined && (
              <VerdictText variant="plain" verdict={{ kind: failure }}>
                {" · "}
                {failure}
              </VerdictText>
            )}
          </button>
        );
      })}
      {canDiff && (
        <CheckboxToggle checked={showDiff} className="ml-auto" onToggle={onToggleDiff}>
          {m.showDiff}
        </CheckboxToggle>
      )}
    </div>
  );
};

type TestSelection = {
  readonly id: string | undefined;
  readonly select: (id: string) => void;
};
export const WorkspaceSelectionContext: Context<null | TestSelection> =
  createContext<null | TestSelection>(null);

const useResultSelection = (tests: readonly LocalTestResult[]) => {
  const workspace = useContext(WorkspaceSelectionContext);
  const [selectedId, setSelectedId] = useState(workspace?.id);
  const [showDiff, setShowDiff] = useState(false);
  const [prevTests, setPrevTests] = useState(tests);
  if (prevTests !== tests) {
    setPrevTests(tests);
    setSelectedId(workspace?.id);
    setShowDiff(false);
  }
  const current =
    tests.find((test) => test.id === selectedId) ??
    tests.find((test) => failureOf(test) !== undefined) ??
    tests[0];
  const select = (id: string): void => {
    setSelectedId(id);
    workspace?.select(id);
  };
  return { current, select, showDiff, setShowDiff };
};

const crashMessage = (m: Messages, test: LocalTestResult): null | string => {
  if (!("expectCrash" in test)) {
    return null;
  }
  return test.crashed === true && test.verdict === "WA"
    ? m.wrongCrash
    : crashOutcome(m)[test.verdict];
};

const displaySummary = (report: RunReport): LocalRunSummary => {
  const summary = summarizeLocalRun(report);
  if (report.kind !== "executed") {
    return summary;
  }
  const failures = report.tests.flatMap((test) => {
    const reason = failureOf(test);
    return reason === undefined ? [] : { id: test.id, reason };
  });
  if (failures.length === 0) {
    return summary;
  }
  const checked = report.tests.filter((test) => test.verdict !== "unchecked");
  const passed = checked.filter((test) => test.verdict === "OK").length;
  return { kind: "partial", passed, total: checked.length, failures };
};

const ExecutedBody = ({
  submittedTests,
  tests,
}: {
  readonly tests: readonly LocalTestResult[];
  readonly submittedTests: readonly LocalTest[];
}): JSX.Element | null => {
  const m = useMessages();
  const inputById = new Map(submittedTests.map((item) => [item.id, item.input]));
  const { current, select, showDiff, setShowDiff } = useResultSelection(tests);
  if (current === undefined) {
    return null;
  }
  const message = crashMessage(m, current);
  const canDiff =
    current.verdict === "WA" &&
    current.expected !== undefined &&
    withoutFinalNewline(current.stdout) !== withoutFinalNewline(current.expected);
  return (
    <>
      <TestPillBar
        canDiff={canDiff}
        currentId={current.id}
        onSelect={select}
        onToggleDiff={setShowDiff}
        showDiff={showDiff}
        tests={tests}
      />
      {message !== null && <span className="text-footnote text-muted">{message}</span>}
      {canDiff && showDiff ? (
        <DiffView actual={current.stdout} expected={current.expected} key={`${current.id}:diff`} />
      ) : (
        <DataCells data={cellDataOf(current, inputById.get(current.id) ?? "")} key={current.id} />
      )}
      <LocalStderr key={`${current.id}:stderr`} test={current} />
    </>
  );
};

/** Local run output: the summary, one pill per test, and the data of the selected test. */
export const LocalRunResult = ({ report, submittedTests }: LocalRunResultProps): JSX.Element => {
  const m = useMessages();
  const summary = displaySummary(report);
  const uncheckedCount =
    report.kind === "executed"
      ? report.tests.filter((test) => test.verdict === "unchecked").length
      : 0;
  return (
    <div aria-live="polite" className="arrive bj-fade-in flex flex-col gap-3">
      {summary.kind === "CE" ? (
        <>
          <VerdictText className="text-body" variant="head" verdict={{ kind: "CE" }}>
            {m.verdictCE}
          </VerdictText>
          <pre
            aria-label={m.compilerOutput}
            className="m-0 rounded-md bg-wash2 px-3 py-2.5 font-mono text-caption whitespace-pre-wrap"
            role="region"
          >
            {summary.compilerLog}
          </pre>
        </>
      ) : (
        <SummaryLine summary={summary} uncheckedCount={uncheckedCount} />
      )}
      {report.kind === "executed" && (
        <ExecutedBody submittedTests={submittedTests} tests={report.tests} />
      )}
    </div>
  );
};
