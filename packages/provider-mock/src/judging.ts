import type { RunSummary, RunTestSummary, TestDataKind, Verdict } from "@better-judge/contract";

import type { ProblemText } from "./statement.ts";

import { T13, V2 } from "./fixture-sources.ts";

type Test = RunTestSummary & {
  readonly open: boolean;
  readonly files: Readonly<Partial<Record<TestDataKind, string>>>;
};

export type Judging = Pick<
  RunSummary,
  "failedTest" | "memoryBytes" | "passedTests" | "timeMs" | "verdict"
> & {
  readonly compilerLog?: string;
  readonly tests: readonly Test[];
};

type JudgeInput = {
  readonly verdict: Verdict;
  readonly source: string;
  readonly isDivision: boolean;
};

const MIB = 1024 * 1024;
const MEMORY = Math.round(1.1 * MIB);
const FIX = /if\s*\(\s*r\s*<\s*0/;

export const autoVerdict = (source: string, isDivision: boolean): Verdict => {
  const matcher = isDivision ? FIX : /printf|cout|print\(/;
  return { kind: matcher.test(source) ? "OK" : "WA" };
};

const divide = (input: string, isCorrected: boolean): string => {
  const [a = 0, b = 1] = input.split(" ").map(Number);
  const quotient = Math.trunc(a / b);
  const remainder = a - quotient * b;
  return isCorrected && remainder < 0
    ? `${quotient - Math.sign(b)} ${remainder + Math.abs(b)}`
    : `${quotient} ${remainder}`;
};

const CHECKERS: Partial<Record<Verdict["kind"], string>> = {
  OK: "OK · ответ совпал",
  PE: "Неправильный формат вывода: лишний или пропущенный перенос строки",
  TL: "Превышен лимит времени 1.00 с",
  ML: "Превышен лимит памяти 64 МБ",
  RT: "Аварийное завершение (Segmentation fault, сигнал 11)",
};

const FAILED_TESTS: Partial<Record<Verdict["kind"], number>> = {
  WA: 2,
  TL: 7,
  ML: 5,
  PT: 5,
  RT: 4,
  PE: 1,
};

type TestCase = {
  readonly input: string;
  readonly answer: string;
  readonly isDivision: boolean;
  readonly output?: string;
  readonly open?: boolean;
};

const failedOutput = (verdict: Verdict, { input, answer, isDivision }: TestCase): string => {
  if (verdict.kind === "WA") {
    return isDivision ? divide(input, false) : "0";
  }
  return verdict.kind === "PE" ? answer.replaceAll(" ", "\n") : "";
};

const resources = (
  verdict: Verdict,
  normalTime: number,
): { readonly timeMs: number; readonly memoryBytes: number } => ({
  timeMs: verdict.kind === "TL" ? 1000 : normalTime,
  memoryBytes: verdict.kind === "ML" ? 64 * MIB : MEMORY,
});

const judgeTest = (index: number, verdict: Verdict, data: TestCase): Test => {
  const { input, answer } = data;
  const isOk = verdict.kind === "OK";
  const output = data.output ?? (isOk ? answer : failedOutput(verdict, data));
  const checker =
    verdict.kind === "WA"
      ? `Несовпадение в строке 1: ожидалось "${answer}", получено "${output}"`
      : CHECKERS[verdict.kind];
  return {
    number: index + 1,
    verdict,
    open: data.open ?? index < 2,
    ...resources(verdict, isOk ? 4 + ((index * 3) % 5) : 10),
    files: {
      input,
      answer,
      output,
      ...(checker !== undefined && { checker }),
      ...(verdict.kind === "RT" && { stderr: "Segmentation fault, сигнал 11" }),
    },
  };
};

const compilerLog = (source: string): string =>
  source === V2
    ? [
        "solution.c: In function ‘main’:",
        "solution.c:8: error: ‘r’ undeclared (first use in this function)",
        "solution.c:8: error: (Each undeclared identifier is reported only once",
        "solution.c:8: error: for each function it appears in.)",
      ].join("\n")
    : "solution.c: In function ‘main’:\nsolution.c:6: error: expected ‘;’ before ‘return’";

const testVerdict = (
  verdict: Verdict,
  testNum: number,
  failedTest: number | undefined,
): Verdict => {
  if (verdict.kind === "PT") {
    if (testNum === 10) {
      return { kind: "TL" };
    }
    return { kind: testNum === 9 || testNum === failedTest ? "WA" : "OK" };
  }
  return testNum === failedTest ? verdict : { kind: "OK" };
};

const divisionInput = (index: number, kind: Verdict["kind"]): string => {
  if (kind === "RT" && index === 3) {
    return "-7 -3";
  }
  if (kind === "PT") {
    const alternate: Readonly<Record<number, string>> = {
      4: "-17 5",
      8: "-7 -3",
      9: "-1000000000 3",
    };
    return alternate[index] ?? T13[index] ?? "";
  }
  return T13[index] ?? "";
};

const testCase = (
  problem: ProblemText,
  index: number,
  { isDivision, verdict }: JudgeInput,
): TestCase => {
  const sample = problem.samples[index] ?? problem.samples[0];
  const input = isDivision ? divisionInput(index, verdict.kind) : (sample?.input ?? "");
  return {
    input,
    answer: isDivision ? divide(input, true) : (sample?.expected ?? ""),
    isDivision,
    open: index < (verdict.kind === "PT" ? 5 : 2),
  };
};

const MASK_TESTS = [
  ["5 0", "1", "1", "OK"],
  ["5 1", "0", "0", "OK"],
  ["8 3", "1", "1", "OK"],
  ["0 0", "0", "0", "OK"],
  ["13 2", "1", "4", "WA"],
  ["1024 10", "1", "1", "OK"],
  ["42 5", "1", "1", "OK"],
  ["63 6", "0", "0", "OK"],
  ["255 7", "1", "128", "WA"],
  ["4294967295 31", "1", "", "TL"],
] as const;

export const partialMaskResult: Judging = {
  verdict: { kind: "PT" },
  failedTest: 5,
  passedTests: 7,
  timeMs: 20,
  memoryBytes: MEMORY,
  tests: MASK_TESTS.map(([input, answer, output, kind], index) => {
    const test = judgeTest(
      index,
      { kind },
      { input, answer, output, isDivision: false, open: index < 5 },
    );
    if (index < 8) {
      return test;
    }
    return { ...test, timeMs: kind === "TL" ? 1000 : 20, memoryBytes: Math.round(1.2 * MIB) };
  }),
};

export const judge = (problem: ProblemText, config: JudgeInput): Judging => {
  const { verdict, source, isDivision } = config;
  if (verdict.kind === "CE") {
    return { verdict, compilerLog: compilerLog(source), tests: [], passedTests: 0 };
  }
  const failedTest = isDivision && verdict.kind === "WA" ? 6 : FAILED_TESTS[verdict.kind];
  const normalCount = verdict.kind === "OK" ? 8 : 0;
  const count = verdict.kind === "PT" ? 10 : (failedTest ?? normalCount);
  const tests = Array.from({ length: count }, (_, index) =>
    judgeTest(index, testVerdict(verdict, index + 1, failedTest), testCase(problem, index, config)),
  );
  return {
    verdict,
    ...resources(verdict, 10),
    tests,
    ...(failedTest !== undefined && { failedTest }),
    passedTests: tests.filter((test) => test.verdict.kind === "OK").length,
  };
};
