import { Ajv2020 } from "ajv/dist/2020";
import { describe, expect, test } from "bun:test";
import { z } from "zod";

import { catalog, errorSymbol, login, request, result } from "./protocol";
import {
  alice,
  type Capabilities,
  capabilities,
  type Contest,
  manifest,
  type Problem,
  schema,
} from "./stand-manifest";
import { testSubmissions } from "./submissions";

const ContestInfo = z.object({ contest_id: z.number(), contest_name: z.string() });
const Compiler = z.object({ id: z.number(), short_name: z.string() });
const ProblemSummary = z.object({ id: z.number(), short_name: z.string(), long_name: z.string() });
const ContestStatus = z.object({
  contest: z.object({
    is_started: z.boolean().optional(),
    score_system: z.number(),
    scheduled_start_time: z.number().optional(),
  }),
  compilers: z.array(Compiler).optional(),
  problems: z.array(ProblemSummary).optional(),
});
const ProblemStatus = z.object({
  problem: z.object({
    id: z.number(),
    use_stdin: z.boolean(),
    use_stdout: z.boolean(),
    time_limit_ms: z.number(),
    max_vm_size: z.coerce.number(),
  }),
  problem_status: z.object({ next_soft_deadline: z.number().positive().optional() }),
});
const SCORE_SYSTEMS = { acm: 0, kirov: 1 };

test("the seed manifest matches its JSON Schema", () => {
  const ajv = new Ajv2020();
  const isValidManifest = ajv.compile(schema);
  const isValid = isValidManifest(manifest);
  expect(isValid, ajv.errorsText(isValidManifest.errors)).toBe(true);
});

test("the seed manifest uses unique contest, problem, account and compiler identities", () => {
  const identities = [
    manifest.contests.map((contest) => contest.id),
    manifest.users.map((user) => user.id),
    manifest.users.map((user) => user.login),
    manifest.languages.map((language) => language.id),
    ...manifest.contests.map((contest) => contest.problems.map((problem) => problem.id)),
  ];
  for (const values of identities) {
    expect(new Set(values).size).toBe(values.length);
  }
});

test("the anonymous endpoint honors the contest catalog setting", async () => {
  const response = await catalog();
  expect(response.status).toBe(200);
  const html = await response.text();
  if (process.env["EJ_CONTEST_SELECT"] === "yes") {
    expect(html).toContain("Select one of available contests");
    for (const contest of manifest.contests) {
      expect(html).toContain(contest.name);
    }
  } else {
    expect(html).toContain("Invalid contest");
  }
});

function testProblem(contest: Contest, problem: Problem, expected: Capabilities) {
  test(`${problem.shortName} exposes its limits and deadline capability`, async () => {
    const session = await login(contest, alice);
    const response = await request("problem-status-json", {
      params: { problem: problem.id },
      session,
    });
    const status = await result(response, ProblemStatus);
    expect(String(status.problem.id)).toBe(problem.id);
    expect(status.problem.use_stdin).toBe(true);
    expect(status.problem.use_stdout).toBe(true);
    expect(status.problem.time_limit_ms).toBe(problem.limits.timeMs);
    expect(status.problem.max_vm_size).toBe(problem.limits.memoryBytes);
    expect(status.problem_status.next_soft_deadline !== undefined).toBe(
      problem.shortName === "B" && expected.deadlines,
    );
  });

  const { attachment, exampleCount } = problem;
  if (exampleCount !== undefined) {
    test(`${problem.shortName} exposes paired statement examples`, async () => {
      const session = await login(contest, alice);
      const response = await request("problem-statement-json", {
        params: { problem: problem.id },
        session,
      });
      const html = await response.text();
      const examples = html.matchAll(
        /<h4>Input<\/h4>\s*<pre>[^<]+<\/pre>\s*<h4>Output<\/h4>\s*<pre>[^<]+<\/pre>/g,
      );
      expect([...examples]).toHaveLength(exampleCount);
    });
  }

  if (attachment !== undefined) {
    test(`${problem.shortName} links a downloadable attachment in its statement`, async () => {
      const session = await login(contest, alice);
      const response = await request("problem-statement-json", {
        params: { problem: problem.id },
        session,
      });
      const statement = await response.text();
      expect(statement.includes(`file=${attachment.name}`)).toBe(true);
      // eJudge renders the Markdown heading as h1; the XML renderer uses its own h3 title.
      const hasMarkdownHeading = /^\s*<h1\b/.test(statement);
      expect(hasMarkdownHeading).toBe(expected.markdown);
      const file = await request("get-file", {
        params: { prob_id: problem.id, file: attachment.name },
        session,
      });
      expect(file.ok).toBe(true);
      expect(file.headers.get("content-type")).toContain(attachment.contentType);
      const bytes = new Uint8Array(await file.arrayBuffer());
      expect([...bytes.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    });
  }
}

function testStartedContest(contest: Contest) {
  const expected = capabilities(contest);
  test("participant status exposes the seeded scoring, problems and languages", async () => {
    const session = await login(contest, alice);
    const status = await result(await request("contest-status-json", { session }), ContestStatus);
    expect(status.contest.is_started).toBe(true);
    expect(status.contest.score_system).toBe(
      SCORE_SYSTEMS[contest.scoreSystem === "kirov" ? "kirov" : "acm"],
    );
    const compilers = status.compilers?.map(({ id, short_name: shortName }) => ({
      id: String(id),
      shortName,
    }));
    expect(compilers).toEqual(manifest.languages);
    const problems = status.problems?.map(({ id, short_name: shortName, long_name: name }) => ({
      id: String(id),
      shortName,
      name,
    }));
    expect(problems).toEqual(
      contest.problems.map(({ id, shortName, name }) => ({ id, shortName, name })),
    );
  });

  test("participant menu reflects standings and clarification access", async () => {
    const session = await login(contest, alice);
    const html = await (await request("main-page", { session })).text();
    expect(html.includes(">Standings<")).toBe(expected.standings);
    expect(html.includes(">Submit clar<")).toBe(expected.clars);
  });

  for (const problem of contest.problems) {
    testProblem(contest, problem, expected);
  }

  testSubmissions(contest, expected);
}

function testFutureContest(contest: Contest) {
  test("the future contest rejects a valid session's problem request as not started", async () => {
    const observer = manifest.users.find((user) => user.contests.includes(contest.id));
    const firstProblem = contest.problems[0];
    if (observer === undefined || firstProblem === undefined) {
      throw new Error("The future contest needs a participant and a problem");
    }
    const session = await login(contest, observer);
    const status = await result(await request("contest-status-json", { session }), ContestStatus);
    expect(status.contest.is_started ?? false).toBe(false);
    expect(status.contest.scheduled_start_time ?? 0).toBeGreaterThan(Date.now() / 1000);
    const response = await request("problem-status-json", {
      params: { problem: firstProblem.id },
      session,
    });
    expect(await errorSymbol(response)).toBe("ERR_CONTEST_NOT_STARTED");
  });
}

for (const contest of manifest.contests) {
  describe(contest.name, () => {
    test("public information exposes the seeded ID and name", async () => {
      const response = await request("contest-info-json", { params: { contest_id: contest.id } });
      const info = await result(response, ContestInfo);
      expect(String(info.contest_id)).toBe(contest.id);
      expect(info.contest_name).toBe(contest.name);
    });

    test("registered participants receive their fixed IDs and JSON sessions", async () => {
      for (const user of manifest.users) {
        expect(contest.users.includes(user.login)).toBe(user.contests.includes(contest.id));
        if (user.contests.includes(contest.id)) {
          await login(contest, user);
        }
      }
    });

    if (contest.started) {
      testStartedContest(contest);
    } else {
      testFutureContest(contest);
    }
  });
}
