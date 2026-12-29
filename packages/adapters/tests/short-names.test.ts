import { describe, expect, it, vi } from "vitest";

import {
  type ContestSession,
  problemId,
  type ProblemSummary,
  type Standings,
} from "@better-judge/contract";

import { displaySession } from "../src/hse/display.ts";
import { decorateHomework } from "../src/hse/homework-session.ts";
import { shortNamesAdapter } from "../src/short-names.ts";

const open = (names: readonly string[], titles: readonly string[] = []) => {
  const problems = names.map((shortName, index): ProblemSummary => {
    const title = titles[index];
    return { id: problemId(String(index)), shortName, ...(title !== undefined && { title }) };
  });
  const table = { problems, rows: [], frozen: false, virtual: false } satisfies Standings;
  const load = vi.fn().mockResolvedValue(table);
  const loadVariant = vi.fn().mockResolvedValue(problems.map(({ id }) => id));
  const session = {
    status: vi.fn().mockResolvedValue({ problems }),
    problem: vi.fn().mockResolvedValue(problems[0]),
    standings: { load },
    variant: { load: loadVariant },
  } as unknown as ContestSession;
  const context = {} as Parameters<typeof shortNamesAdapter.decorate>[1];
  return { load, loadVariant, problems, session: shortNamesAdapter.decorate(session, context) };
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
      ["02-7", "03-8", "IPv6", "Base64", "В гостях", "sum"],
      ["02-7", "03-8", "IPv6", "Base64", "В гостях", "sum"],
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

  it("asks for the table and variant by the judge's names and shows the short ones", async () => {
    const { load, loadVariant, problems, session } = open(
      ["A (start)", "B (end)"],
      ["Sum", "Tree"],
    );
    const status = await session.status();
    const table = await session.standings?.load(undefined, status.problems);
    const ids = await session.variant?.load(undefined, status.problems);
    expect(load).toHaveBeenCalledWith(undefined, problems);
    expect(loadVariant).toHaveBeenCalledWith(undefined, problems);
    expect(table?.problems.map(({ shortName }) => shortName)).toEqual(["A", "B"]);
    expect(ids).toEqual(problems.map(({ id }) => id));
    expect(session.standings).toBe(session.standings);
    expect(session.variant).toBe(session.variant);
  });

  it("preserves HSE variant matching and standings when composed with displaySession", async () => {
    const problems: readonly ProblemSummary[] = [
      { id: problemId("1"), shortName: "IPv6" },
      { id: problemId("2"), shortName: "02-7" },
      { id: problemId("3"), shortName: "03-8" },
    ];
    const base = {
      ref: {
        instance: { origin: "https://judge.example", entryPath: "/new-client" },
        contestId: "1",
      },
      status: vi.fn().mockResolvedValue({ problems, languages: [], showScores: true }),
      problem: vi.fn().mockResolvedValue(problems[0]),
      runs: vi.fn().mockResolvedValue([]),
      run: vi.fn(),
      statement: vi.fn(),
    } as unknown as ContestSession;
    const state = {
      version: 1,
      publishedVersion: 1,
      nextAttemptAt: 0,
      value: {
        url: "https://hse.example/group",
        partial: false,
        hasBrokenTabs: false,
        homeworks: [
          {
            contestId: "1",
            title: "HW 1",
            problemNumbers: ["6", "7"],
            publishedRows: [
              {
                displayName: "Ivan",
                isCurrentUser: true,
                problems: [
                  { number: "6", verdict: "AC" as const },
                  { number: "7", verdict: "OK" as const },
                ],
              },
            ],
            deadlineAt: null,
            deadlineConfirmedAt: undefined,
            deadlineStale: false,
            variantConfirmedAt: 1,
            variantStale: false,
          },
        ],
      },
    };
    const homework = decorateHomework({
      session: base,
      loadGroup: () => ({
        isExpired: () => false,
        read: vi.fn().mockResolvedValue(state),
        refresh: vi.fn().mockResolvedValue(true),
        snapshot: () => state,
      }),
      logger: { warn: vi.fn() },
      subscribe: vi.fn(() => vi.fn()),
    });
    const composed = shortNamesAdapter.decorate(
      displaySession(base, homework),
      {} as Parameters<typeof shortNamesAdapter.decorate>[1],
    );
    const status = await composed.status();
    expect(status.problems.map(({ shortName }) => shortName)).toEqual(["IPv6", "7", "8"]);
    expect(await composed.variant?.load(undefined, status.problems)).toEqual([
      problemId("1"),
      problemId("2"),
      problemId("3"),
    ]);
    const table = await composed.standings?.load(undefined, status.problems);
    expect(table?.rows[0]?.cells).toEqual([{ problemId: problemId("2"), verdict: { kind: "OK" } }]);
  });
});
