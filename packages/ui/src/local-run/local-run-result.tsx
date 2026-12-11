import { type JSX, useState } from "react";

import {
  type LocalRunSummary,
  type LocalTest,
  type LocalTestResult,
  type RunReport,
  summarizeLocalRun,
} from "@better-judge/contract";

import { VerdictChip, VerdictText } from "../kit/display/verdict.tsx";
import { DiffView } from "./diff-view.tsx";
import { formatTestLabel, LOCAL_RUN_UNKNOWN_TOOLCHAIN_NOTE } from "./local-run-model.ts";

export type LocalRunResultProps = {
  readonly report: RunReport;
  readonly submittedTests: readonly LocalTest[];
};

const SummaryHeadline = ({ summary }: { readonly summary: LocalRunSummary }): JSX.Element => {
  switch (summary.kind) {
    case "CE": {
      return (
        <div className="flex items-center gap-2">
          <VerdictChip verdict={{ kind: "CE" }} />
          <VerdictText variant="head" verdict={{ kind: "CE" }}>
            Ошибка компиляции
          </VerdictText>
        </div>
      );
    }
    case "ok": {
      return (
        <div className="flex items-center gap-2">
          <VerdictChip verdict={{ kind: "OK" }} />
          <VerdictText variant="head" verdict={{ kind: "OK" }}>
            OK
          </VerdictText>
        </div>
      );
    }
    case "executed": {
      return <span className="text-subhead font-semibold text-ink">Запуск выполнен</span>;
    }
    case "partial": {
      return (
        <span className="text-subhead font-semibold text-ink tabular-nums">
          Пройден {summary.passed} из {summary.total} тестов
        </span>
      );
    }
  }
};

const formatMetrics = (test: LocalTestResult): null | string => {
  const parts: string[] = [];
  if (test.timeMs !== undefined) {
    parts.push(`${test.timeMs} мс`);
  }
  if (test.memoryBytes !== undefined) {
    const mb = (test.memoryBytes / (1024 * 1024)).toFixed(1);
    parts.push(`${mb} МБ`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
};

const pillToneClass = (
  failureReason: string | undefined,
  verdict: LocalTestResult["verdict"],
): string => {
  if (failureReason !== undefined) {
    return "bj-tone-bad";
  }
  return verdict === "OK" ? "bj-tone-ok" : "bg-wash text-ink";
};

const TestDetailBox = ({
  input,
  test,
}: {
  readonly test: LocalTestResult;
  readonly input: string | undefined;
}): JSX.Element => {
  const metrics = formatMetrics(test);
  const shouldShowDiff = test.expected !== undefined && test.stdout !== test.expected;

  return (
    <div className="flex flex-col gap-2.5">
      {input !== undefined && (
        <div className="flex flex-col gap-1">
          <span className="text-caption text-faint">Ввод</span>
          <pre className="m-0 max-h-36 overflow-auto rounded-md border border-rule bg-wash2 px-2.5 py-2 font-mono text-caption/5 whitespace-pre text-ink">
            {input}
          </pre>
        </div>
      )}
      {test.expected !== undefined && (
        <div className="flex flex-col gap-1">
          <span className="text-caption text-faint">Ожидаемый вывод</span>
          <pre className="m-0 max-h-36 overflow-auto rounded-md border border-rule bg-wash2 px-2.5 py-2 font-mono text-caption/5 whitespace-pre text-ink">
            {test.expected.length > 0 ? test.expected : "(пустой вывод)"}
          </pre>
        </div>
      )}
      <div className="flex flex-col gap-1">
        <span className="text-caption text-faint">
          {test.expected === undefined ? "Вывод (без проверки)" : "Получено"}
        </span>
        <pre className="m-0 max-h-36 overflow-auto rounded-md border border-rule bg-wash2 px-2.5 py-2 font-mono text-caption/5 whitespace-pre text-ink">
          {test.stdout.length > 0 ? test.stdout : "(пустой вывод)"}
        </pre>
      </div>
      {shouldShowDiff && <DiffView actual={test.stdout} expected={test.expected} />}
      {test.stderr.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-caption text-faint">stderr</span>
          <pre className="m-0 max-h-36 overflow-auto rounded-md border border-rule bg-bad-bg px-2.5 py-2 font-mono text-caption/5 whitespace-pre text-bad">
            {test.stderr}
          </pre>
        </div>
      )}
      {metrics !== null && <div className="text-caption text-muted tabular-nums">{metrics}</div>}
    </div>
  );
};

const ExecutedResultsBody = ({
  summary,
  submittedTests,
  tests,
}: {
  readonly tests: readonly LocalTestResult[];
  readonly summary: LocalRunSummary;
  readonly submittedTests: readonly LocalTest[];
}): JSX.Element | null => {
  const failureById = new Map(
    summary.kind === "partial" ? summary.failures.map((item) => [item.id, item.reason]) : [],
  );
  const inputById = new Map(submittedTests.map((item) => [item.id, item.input]));

  const defaultIndex = Math.max(
    0,
    tests.findIndex((test) => failureById.has(test.id)),
  );
  const [selectedId, setSelectedId] = useState<null | string>(null);
  const current = tests.find((test) => test.id === selectedId) ?? tests[defaultIndex];
  if (current === undefined) {
    return null;
  }

  return (
    <>
      <div className="flex flex-wrap gap-1.5">
        {tests.map((test, index) => {
          const failureReason = failureById.get(test.id);
          const isSelected = test.id === current.id;
          const toneClass = pillToneClass(failureReason, test.verdict);
          return (
            <button
              aria-pressed={isSelected}
              className={`bj-press hit-44 relative inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-footnote ${toneClass} ${
                isSelected ? "border-current font-semibold" : "border-transparent"
              }`}
              key={test.id}
              onClick={() => {
                setSelectedId(test.id);
              }}
              type="button"
            >
              <span>{formatTestLabel(test.id, index)}</span>
              {failureReason !== undefined && (
                <VerdictText variant="plain" verdict={{ kind: failureReason }}>
                  {failureReason}
                </VerdictText>
              )}
              {test.verdict === "unchecked" && (
                <span className="text-caption text-muted">без проверки</span>
              )}
            </button>
          );
        })}
      </div>
      <TestDetailBox input={inputById.get(current.id)} key={current.id} test={current} />
    </>
  );
};

const ReportDetailSection = ({
  report,
  submittedTests,
  summary,
}: {
  readonly report: RunReport;
  readonly summary: LocalRunSummary;
  readonly submittedTests: readonly LocalTest[];
}): JSX.Element | null => {
  if (summary.kind === "CE") {
    return (
      <pre
        aria-label="Вывод компилятора"
        className="m-0 max-h-56 overflow-auto rounded-md border border-rule bg-wash2 px-3 py-2.5 font-mono text-caption/5 whitespace-pre-wrap text-ink"
        role="region"
      >
        {summary.compilerLog}
      </pre>
    );
  }
  if (report.kind === "executed") {
    return (
      <ExecutedResultsBody submittedTests={submittedTests} summary={summary} tests={report.tests} />
    );
  }
  return null;
};

/** Displays local run results strictly derived from contract summarizeLocalRun(report). */
export const LocalRunResult = ({ report, submittedTests }: LocalRunResultProps): JSX.Element => {
  const summary = summarizeLocalRun(report);

  return (
    <div aria-live="polite" className="bj-fade-in flex flex-col gap-3">
      <SummaryHeadline summary={summary} />
      {report.approximate && (
        <p className="m-0 rounded-md border border-rule bg-warn-bg px-3 py-1.5 text-caption text-warn">
          {LOCAL_RUN_UNKNOWN_TOOLCHAIN_NOTE}
        </p>
      )}
      {report.compileOptions !== undefined && (
        <div className="text-caption text-muted">
          <p>
            {report.compileOptions.source === "published"
              ? "Опции компилятора из контеста"
              : "Свои опции компилятора"}
          </p>
          <pre className="whitespace-pre-wrap">
            {report.compileOptions.text === "" ? "Нет опций" : report.compileOptions.text}
          </pre>
          {report.compileOptions.unsupported.length > 0 && (
            <p>Локальный компилятор не применил: {report.compileOptions.unsupported.join(" ")}</p>
          )}
        </div>
      )}
      <ReportDetailSection report={report} submittedTests={submittedTests} summary={summary} />
    </div>
  );
};
