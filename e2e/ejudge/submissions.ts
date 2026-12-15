import { expect, test } from "bun:test";
import { z } from "zod";

import { errorSymbol, login, request, result, type Session, submission } from "./protocol";
import {
  alice,
  type Capabilities,
  type Contest,
  manifest,
  type Problem,
  python,
} from "./stand-manifest";

const RunId = z.object({ run_id: z.number().int().nonnegative() });
const TestReport = z.object({ num: z.number(), status: z.number() });
const CompilerLog = z.object({ method: z.literal(1), size: z.int().positive(), data: z.base64() });
const COMPILE_ERROR = 1;
// Both ACM releases can return an empty report when compilation failed.
const RunReport = z
  .object({
    run: z.object({ status: z.number(), is_report_enabled: z.boolean().optional() }),
    testing_report: z.object({ tests: z.array(TestReport).optional() }).optional(),
    compiler_output: z.object({ content: CompilerLog }).optional(),
  })
  .refine(
    ({ run, testing_report }) =>
      run.status === COMPILE_ERROR ||
      testing_report === undefined ||
      testing_report.tests !== undefined,
    { path: ["testing_report", "tests"] },
  );
const CustomRunId = z.object({ submit_id: z.number().positive() });
const CustomRunResult = z.object({ status: z.number(), output: z.string().optional() });
const OK = 0;
const TIME_LIMIT = 3;
const POLL_TIMEOUT = 45_000;
const SUM = "print(sum(map(int, input().split())))\n";

async function poll<T>(read: () => Promise<T>, isComplete: (reply: T) => boolean): Promise<T> {
  const deadline = Date.now() + 30_000;
  do {
    const reply = await read();
    if (isComplete(reply)) {
      return reply;
    }
    await Bun.sleep(200);
  } while (Date.now() < deadline);
  throw new Error("eJudge did not finish testing within 30 seconds");
}

// eJudge's transient run statuses occupy the 95–99 range.
function isFinished(status: number): boolean {
  return status < 95 || status > 99;
}

async function judge(session: Session, params: FormData) {
  const { run_id: runId } = await result(await request("submit-run", { params, session }), RunId);
  const report = await poll(
    async () => {
      const response = await request("run-status-json", {
        params: { run_id: String(runId) },
        session,
      });
      return await result(response, RunReport);
    },
    ({ run }) => isFinished(run.status),
  );
  return { runId, report };
}

function testSumSubmissions(contest: Contest, sum: Problem, expected: Capabilities) {
  test(
    "a correct submission gets OK with the configured report depth",
    async () => {
      const session = await login(contest, alice);
      const { runId, report } = await judge(session, submission(sum.id, python.id, SUM));
      expect(report.run.status).toBe(OK);
      const hasTestData = expected.protocolDepth === "testData";
      expect(report.run.is_report_enabled ?? false).toBe(hasTestData);
      expect(report.testing_report?.tests?.length ?? 0).toBe(hasTestData ? sum.testCount : 0);
      const testInput = await request("run-test-json", {
        params: { run_id: String(runId), num: "1", index: "0" },
        session,
      });
      if (hasTestData) {
        expect(testInput.headers.get("content-type")).toContain("application/octet-stream");
        expect((await testInput.text()).trim().split(/\s+/)).toHaveLength(2);
      } else {
        expect(await errorSymbol(testInput)).toBe("ERR_PERMISSION_DENIED");
      }
    },
    POLL_TIMEOUT,
  );

  test(
    "custom stdin runs follow the contest capability",
    async () => {
      const session = await login(contest, alice);
      const body = submission(sum.id, python.id, SUM);
      body.set("file_input", new File(["17 25\n"], "input.txt", { type: "text/plain" }));
      const reply = await request("submit-run-input", { params: body, session });
      if (expected.customRun) {
        const { submit_id: submitId } = await result(reply, CustomRunId);
        const output = await poll(
          async () => {
            const response = await request("get-submit", {
              params: { submit_id: String(submitId) },
              session,
            });
            return await result(response, CustomRunResult);
          },
          ({ status }) => isFinished(status),
        );
        expect(output.status).toBe(OK);
        expect(output.output?.trim()).toBe("42");
      } else {
        expect(await errorSymbol(reply)).toBe("ERR_INV_PROB_ID");
      }
    },
    POLL_TIMEOUT,
  );
}

function testOtherSubmissions(contest: Contest) {
  const sequence = contest.problems.find((problem) => problem.shortName === "B");
  if (sequence !== undefined) {
    test(
      "the sequence checker accepts integers separated by different whitespace",
      async () => {
        const session = await login(contest, alice);
        const source =
          "from itertools import accumulate\ninput()\nprint(*accumulate(map(int, input().split())), sep='\\n')\n";
        const { report } = await judge(session, submission(sequence.id, python.id, source));
        expect(report.run.status).toBe(OK);
      },
      POLL_TIMEOUT,
    );
  }

  const slow = contest.problems.find((problem) => problem.shortName === "C");
  if (slow !== undefined) {
    test(
      "problem C accepts a constant-time solution and stops a CPU-bound one",
      async () => {
        const session = await login(contest, alice);
        const fast = submission(slow.id, python.id, "n = int(input())\nprint(n * (n + 1) // 2)\n");
        expect((await judge(session, fast)).report.run.status).toBe(OK);
        const busy = submission(slow.id, python.id, "while True:\n    pass\n");
        const { report } = await judge(session, busy);
        // ACM stops at the first failed test. Kirov can aggregate failures as Partial.
        if (contest.scoreSystem === "acm") {
          expect(report.run.status).toBe(TIME_LIMIT);
        }
        const tests = report.testing_report?.tests;
        expect(tests).toHaveLength(contest.scoreSystem === "acm" ? 1 : slow.testCount);
        expect(tests?.every((entry) => entry.status === TIME_LIMIT)).toBe(true);
      },
      POLL_TIMEOUT,
    );
  }
}

const VERDICT_CASES = [
  {
    name: "valid C",
    compiler: "gcc",
    filename: "solution.c",
    status: OK,
    text: '#include <stdio.h>\nint main(void) { int a, b; scanf("%d%d", &a, &b); printf("%d\\n", a + b); }',
  },
  {
    name: "valid C++",
    compiler: "g++",
    filename: "solution.cpp",
    status: OK,
    text: '#include <iostream>\nint main() { int a, b; std::cin >> a >> b; std::cout << a + b << "\\n"; }',
  },
  {
    name: "wrong answer",
    compiler: "python3",
    filename: "solution.py",
    status: 5,
    text: "print(-999999999)\n",
  },
  {
    name: "compile error",
    compiler: "gcc",
    filename: "solution.c",
    status: COMPILE_ERROR,
    text: "int main(void) { return ; syntax error }",
  },
  {
    name: "runtime error",
    compiler: "python3",
    filename: "solution.py",
    status: 2,
    text: 'raise RuntimeError("sample")\n',
  },
];

function testVerdicts(contest: Contest, sum: Problem, expected: Capabilities) {
  // ACM exposes the single verdict to the participant. Kirov can aggregate failures as Partial.
  for (const { compiler, filename, name, status, text } of VERDICT_CASES) {
    test(
      name,
      async () => {
        const language = manifest.languages.find((candidate) => candidate.shortName === compiler);
        if (language === undefined) {
          throw new Error(`Missing compiler for ${name}: ${compiler}`);
        }
        const session = await login(contest, alice);
        const { report } = await judge(
          session,
          submission(sum.id, language.id, { filename, text }),
        );
        expect(report.run.status).toBe(status);
        if (status !== COMPILE_ERROR) {
          return;
        }
        expect(report.testing_report?.tests ?? []).toHaveLength(0);
        if (expected.protocolDepth !== "testData") {
          return;
        }
        const log = report.compiler_output?.content;
        if (log === undefined) {
          throw new Error("Missing compiler log");
        }
        expect(atob(log.data)).toHaveLength(log.size);
      },
      POLL_TIMEOUT,
    );
  }
}

export function testSubmissions(contest: Contest, expected: Capabilities) {
  const sum = contest.problems.find((problem) => problem.shortName === "A");
  if (sum !== undefined) {
    testSumSubmissions(contest, sum, expected);
    if (contest.scoreSystem === "acm") {
      testVerdicts(contest, sum, expected);
    }
  }
  testOtherSubmissions(contest);
}
