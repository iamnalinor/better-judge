import { type JSX, useState } from "react";

import {
  type LocalRunSummary,
  type LocalTest,
  type LocalTestResult,
  type RunReport,
  summarizeLocalRun,
} from "@better-judge/contract";

import { VerdictText } from "../../kit/display/verdict.tsx";

export type WorkspaceLocalRunResultProps = {
  readonly report: RunReport;
  readonly submittedTests: readonly LocalTest[];
};

const SummaryHeadline = ({ summary }: { readonly summary: LocalRunSummary }): JSX.Element => {
  switch (summary.kind) {
    case "CE": {
      return (
        <VerdictText variant="head" verdict={{ kind: "CE" }}>
          Ошибка компиляции
        </VerdictText>
      );
    }
    case "ok": {
      return (
        <VerdictText variant="head" verdict={{ kind: "OK" }}>
          OK
        </VerdictText>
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

const formatTestLabel = (id: string, index: number): string =>
  id === "custom" ? "Свой ввод" : `Пример ${index + 1}`;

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
}): JSX.Element => (
  <div className="flex flex-col gap-2">
    {input !== undefined && (
      <div className="flex flex-col gap-1">
        <span className="text-caption text-faint">Ввод</span>
        <pre className="m-0 max-h-28 overflow-auto rounded-md border border-rule bg-wash2 px-2.5 py-2 font-mono text-caption whitespace-pre text-ink">
          {input}
        </pre>
      </div>
    )}
    {test.expected !== undefined && (
      <div className="flex flex-col gap-1">
        <span className="text-caption text-faint">Ожидается</span>
        <pre className="m-0 max-h-28 overflow-auto rounded-md border border-rule bg-wash2 px-2.5 py-2 font-mono text-caption whitespace-pre text-ink">
          {test.expected.length > 0 ? test.expected : "(пустой вывод)"}
        </pre>
      </div>
    )}
    <div className="flex flex-col gap-1">
      <span className="text-caption text-faint">
        {test.expected === undefined ? "Вывод (без проверки)" : "Получено"}
      </span>
      <pre className="m-0 max-h-28 overflow-auto rounded-md border border-rule bg-wash2 px-2.5 py-2 font-mono text-caption whitespace-pre text-ink">
        {test.stdout.length > 0 ? test.stdout : "(пустой вывод)"}
      </pre>
    </div>
    {test.stderr.length > 0 && (
      <div className="flex flex-col gap-1">
        <span className="text-caption text-faint">stderr</span>
        <pre className="m-0 max-h-28 overflow-auto rounded-md border border-rule bg-bad-bg px-2.5 py-2 font-mono text-caption whitespace-pre text-bad">
          {test.stderr}
        </pre>
      </div>
    )}
  </div>
);

const ExecutedResults = ({
  submittedTests,
  summary,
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
          return (
            <button
              aria-pressed={isSelected}
              className={`bj-press hit-44 relative inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-footnote ${pillToneClass(failureReason, test.verdict)} ${
                isSelected ? "border-current" : "border-transparent"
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
            </button>
          );
        })}
      </div>
      <TestDetailBox input={inputById.get(current.id)} test={current} />
    </>
  );
};

/** Displays built-in local run results with verdict summary and applied/skipped compile flags. */
export const WorkspaceLocalRunResult = ({
  report,
  submittedTests,
}: WorkspaceLocalRunResultProps): JSX.Element => {
  const summary = summarizeLocalRun(report);

  const unsupported = report.compileOptions?.unsupported ?? [];

  return (
    <div aria-live="polite" className="bj-fade-in flex flex-col gap-3">
      <SummaryHeadline summary={summary} />
      {unsupported.length > 0 && (
        <p className="m-0 text-caption text-muted">
          Пропущены локальным компилятором:{" "}
          <span className="font-mono">{unsupported.join(" ")}</span>
        </p>
      )}
      {report.approximate && (
        <p className="m-0 rounded-md border border-rule bg-warn-bg px-3 py-1.5 text-caption text-warn">
          Версия компилятора приближённая и может отличаться от проверяющей системы.
        </p>
      )}
      {summary.kind === "CE" ? (
        <pre
          aria-label="Вывод компилятора"
          className="m-0 max-h-48 overflow-auto rounded-md border border-rule bg-wash2 px-3 py-2 font-mono text-caption whitespace-pre-wrap text-ink"
          role="region"
        >
          {summary.compilerLog}
        </pre>
      ) : (
        report.kind === "executed" && (
          <ExecutedResults submittedTests={submittedTests} summary={summary} tests={report.tests} />
        )
      )}
    </div>
  );
};
