import { describe, expect, it, vi } from "vitest";

import {
  type ContestSession,
  problemId,
  type ProblemSummary,
  type Standings,
} from "@better-judge/contract";

import { shortNamesAdapter } from "../src/short-names.ts";

const open = (names: readonly string[], titles: readonly string[] = []) => {
  const problems = names.map((shortName, index): ProblemSummary => {
    const title = titles[index];
    return { id: problemId(String(index)), shortName, ...(title !== undefined && { title }) };
  });
  const table = { problems, rows: [], frozen: false, virtual: false } satisfies Standings;
  const load = vi.fn().mockResolvedValue(table);
  const session = {
    status: vi.fn().mockResolvedValue({ problems }),
    problem: vi.fn().mockResolvedValue(problems[0]),
    standings: { load },
  } as unknown as ContestSession;
  const context = {} as Parameters<typeof shortNamesAdapter.decorate>[1];
  return { load, problems, session: shortNamesAdapter.decorate(session, context) };
};

const shownNames = async (names: readonly string[]) => {
  const { problems } = await open(names).session.status();
  return problems.map(({ shortName }) => shortName);
};

describe("short problem names", () => {
  it.each([
    [
      ["A (start)", "F (classic)", "J (golden)"],
      ["A", "F", "J"],
    ],
    [
      ["Task 1", "Task 2", "problem_12"],
      ["1", "2", "12"],
    ],
    [
      ["A (easy)", "A (hard)", "B (easy)"],
      ["A (easy)", "A (hard)", "B"],
    ],
    [
      ["A", "A (hard)"],
      ["A", "A (hard)"],
    ],
    [
      ["02-7", "03-8", "В гостях", "sum"],
      ["02-7", "03-8", "В гостях", "sum"],
    ],
  ])("shows %j as %j", async (names, expected) => {
    expect(await shownNames(names)).toEqual(expected);
  });

  it("keeps the full name as the title only when the problem has none", async () => {
    const { session } = open(["A (start)", "B (end)"], ["Sum"]);
    const { problems } = await session.status();
    expect(problems.map(({ title }) => title)).toEqual(["Sum", "B (end)"]);
    expect(await session.problem(problemId("0"))).toMatchObject({ shortName: "A", title: "Sum" });
  });

  it("asks for the table by the judge's names and shows the short ones", async () => {
    const { load, problems, session } = open(["A (start)", "B (end)"], ["Sum", "Tree"]);
    const status = await session.status();
    const table = await session.standings?.load(undefined, status.problems);
    expect(load).toHaveBeenCalledWith(undefined, problems);
    expect(table?.problems.map(({ shortName }) => shortName)).toEqual(["A", "B"]);
    expect(session.standings).toBe(session.standings);
  });
});
