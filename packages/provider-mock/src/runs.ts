import {
  type ByteRange,
  languageId,
  problemId,
  type ProblemId,
  type RunDetails,
  runId,
  type RunId,
  type RunSummary,
  type SubmitInput,
  type TestDataKind,
  type Verdict,
} from "@better-judge/contract";

import type { ProblemText } from "./statement.ts";
import type { Tweaks } from "./tweaks.ts";
import type { MockContest } from "./world.ts";

import { failure } from "./failure.ts";
import { autoVerdict, judge, type Judging } from "./judging.ts";

type Run = {
  readonly summary: Omit<RunSummary, "verdict">;
  readonly source: string;
  readonly outcome: Judging;
  remaining: number;
  readonly initialPolls: number;
  readonly isSeeded: boolean;
};

const pendingVerdict = (run: Run): undefined | Verdict => {
  if (run.remaining === 0) {
    return undefined;
  }
  return { kind: run.remaining === run.initialPolls ? "Q" : "RUN" };
};

const shouldProjectPartial = (run: Run, scoring: Tweaks["scoring"]): boolean =>
  run.isSeeded && scoring === "count" && run.outcome.verdict.kind === "PT";

const summarize = (run: Run, scoring: Tweaks["scoring"]): RunSummary => {
  const pending = pendingVerdict(run);
  if (pending !== undefined) {
    return { ...run.summary, verdict: pending };
  }
  const { tests: _tests, compilerLog: _compilerLog, ...outcome } = run.outcome;
  if (shouldProjectPartial(run, scoring)) {
    return { ...run.summary, ...outcome, verdict: { kind: "WA" }, passedTests: 4 };
  }
  const acceptedScore = outcome.verdict.kind === "OK" ? 100 : 0;
  const score = outcome.verdict.kind === "PT" ? 65 : acceptedScore;
  return { ...run.summary, ...outcome, ...(scoring === "points" && { score }) };
};

const encoder = new TextEncoder();
const availableFiles = (
  test: Judging["tests"][number],
  tweaks: Tweaks,
): Readonly<Partial<Record<TestDataKind, string>>> => {
  if (tweaks.protocolDepth !== "testData" || (tweaks.testData === "selective" && !test.open)) {
    return {};
  }
  const { checker, ...files } = test.files;
  return {
    ...files,
    ...(tweaks.checker && checker !== undefined && checker !== "" && { checker }),
  };
};

const visibleTests = (run: Run, tweaks: Tweaks): Judging["tests"] => {
  if (run.remaining > 0) {
    return [];
  }
  const { failedTest, tests } = run.outcome;
  return shouldProjectPartial(run, tweaks.scoring) ? tests.slice(0, failedTest) : tests;
};

const detail = (run: Run, tweaks: Tweaks): RunDetails => {
  const { protocolDepth } = tweaks;
  const summary = summarize(run, tweaks.scoring);
  const isCompleted = pendingVerdict(run) === undefined;
  const { compilerLog } = run.outcome;
  const result = {
    ...summary,
    source: run.source,
    ...(isCompleted && compilerLog !== undefined && { compilerLog }),
  };
  if (protocolDepth === "verdict") {
    return { ...result, protocolDepth };
  }
  return {
    ...result,
    protocolDepth,
    tests: visibleTests(run, tweaks).map((test) => {
      const { open: _open, files: _files, ...item } = test;
      const data = Object.fromEntries(
        Object.entries(availableFiles(test, tweaks)).map(([kind, preview]) => [
          kind,
          { preview, sizeBytes: encoder.encode(preview).length },
        ]),
      );
      return Object.keys(data).length === 0 ? item : { ...item, data };
    }),
  };
};

export type RunHistory = {
  readonly list: (id: ProblemId | undefined, scoring: Tweaks["scoring"]) => readonly RunSummary[];
  readonly submit: (
    input: SubmitInput,
    setup: {
      readonly problem: ProblemText;
      readonly at: number;
      readonly script: Tweaks["verdictScript"];
    },
  ) => RunId;
  readonly read: (id: RunId, tweaks: Tweaks) => RunDetails;
  readonly bytes: (
    query: {
      readonly id: RunId;
      readonly testNum: number;
      readonly kind: TestDataKind;
      readonly range: ByteRange | undefined;
    },
    tweaks: Tweaks,
  ) => Uint8Array;
};

const isDivision = (contestId: string, id: ProblemId): boolean =>
  contestId === "2401" && id === "13";

const seeded = (contest: MockContest, offset: number): readonly Run[] => {
  const problems = new Map(contest.problems.map((problem) => [problem.no, problem]));
  const runs: Run[] = [];
  const fixtures = contest.runs ?? [];
  for (const { no, problemNo, at, kind, source, outcome } of fixtures) {
    const problem = problems.get(problemNo);
    if (problem === undefined) {
      continue;
    }
    const pid = problemId(String(problemNo));
    runs.push({
      summary: {
        id: runId(String(no)),
        problemId: pid,
        submittedAt: at + offset,
        languageId: languageId("c"),
      },
      remaining: 0,
      initialPolls: 0,
      isSeeded: true,
      source,
      outcome:
        outcome ??
        judge(problem, {
          verdict: { kind },
          source,
          isDivision: isDivision(contest.id, pid),
        }),
    });
  }
  return runs;
};

export const createRunHistory = (
  contest: MockContest,
  offset: number,
  hasSeeds: boolean,
): RunHistory => {
  const runs = new Map(
    (hasSeeds ? seeded(contest, offset) : []).map((run) => [run.summary.id, run]),
  );
  let nextId = Math.max(0, ...[...runs.keys()].map(Number)) + 1;
  const find = (id: RunId): Run => {
    const run = runs.get(id);
    if (run === undefined) {
      throw failure("notFound", "RUN_NOT_FOUND");
    }
    return run;
  };
  return {
    list: (id, scoring) =>
      [...runs.values()]
        .filter((run) => id === undefined || run.summary.problemId === id)
        .map((run) => summarize(run, scoring)),
    submit: ({ problemId: pid, languageId: lang, source }, { problem, at, script }) => {
      const id = runId(String(nextId));
      nextId += 1;
      const isDivisionProblem = isDivision(contest.id, pid);
      const verdict =
        script.verdict === "auto" ? autoVerdict(source, isDivisionProblem) : script.verdict;
      runs.set(id, {
        summary: { id, problemId: pid, submittedAt: at, languageId: lang },
        outcome: judge(problem, { verdict, source, isDivision: isDivisionProblem }),
        source,
        remaining: script.polls,
        initialPolls: script.polls,
        isSeeded: false,
      });
      return id;
    },
    read: (id, tweaks) => {
      const run = find(id);
      run.remaining = Math.max(0, run.remaining - 1);
      return detail(run, tweaks);
    },
    bytes: ({ id, testNum, kind, range }, tweaks) => {
      const run = find(id);
      const test = visibleTests(run, tweaks).find(({ number }) => number === testNum);
      const file = test === undefined ? undefined : availableFiles(test, tweaks)[kind];
      if (file === undefined) {
        throw failure("notFound", "TEST_DATA_UNAVAILABLE");
      }
      const offset = Math.max(0, range?.offset ?? 0);
      const bytes = encoder.encode(file);
      return bytes.slice(offset, offset + Math.max(0, range?.length ?? bytes.length));
    },
  };
};
