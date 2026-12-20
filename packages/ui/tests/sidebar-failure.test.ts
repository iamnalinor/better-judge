import { expect, it } from "vitest";

import { providerError } from "@better-judge/contract";

import { sidebarFailure } from "../src/screens/workspace/sidebar-failure.ts";

const offline = providerError({ kind: "offline", retryable: true }, null, {
  requestDiagnostic: {
    operation: "list-runs-json",
    resource: "https://judge.example/cgi-bin/client",
  },
});
const forbidden = providerError({ kind: "forbidden", retryable: false }, null, {
  httpStatus: 403,
});

it("names the failed submissions plainly and keeps the cause in the diagnostic", () => {
  const failure = sidebarFailure({ runsError: offline, problems: [] });
  expect(failure?.headline).toBe("Не удалось загрузить посылки. Проверь соединение.");
  expect(failure?.headline).not.toMatch(/\d/u);
  expect(failure?.diagnostic).toMatch(/^Посылки: .*list-runs-json/u);
});

it("groups failed problem results in one sentence", () => {
  expect(
    sidebarFailure({
      runsError: undefined,
      problems: [{ shortName: "A", error: forbidden }],
    })?.headline,
  ).toBe("Не удалось загрузить результат по задаче A.");
  const failure = sidebarFailure({
    runsError: undefined,
    problems: [
      { shortName: "A", error: forbidden },
      { shortName: "B", error: offline },
    ],
  });
  expect(failure?.headline).toBe(
    "Не удалось загрузить результаты по задачам A, B. Проверь соединение.",
  );
  expect(failure?.diagnostic.split("\n")).toEqual([
    expect.stringMatching(/^Задача A: .*HTTP 403/u),
    expect.stringMatching(/^Задача B: /u),
  ]);
});

it("puts the submissions first when both fail and stays silent without failures", () => {
  const failure = sidebarFailure({
    runsError: forbidden,
    problems: [{ shortName: "C", error: forbidden }],
  });
  expect(failure?.headline).toBe("Не удалось загрузить посылки и результат по задаче C.");
  expect(sidebarFailure({ runsError: undefined, problems: [] })).toBeUndefined();
});

it("counts a long list of problems and keeps each one in the diagnostic", () => {
  const problems = Array.from({ length: 12 }, (_, index) => ({
    shortName: String.fromCodePoint(65 + index),
    error: new Error("HTTP 400"),
  }));
  const failure = sidebarFailure({ runsError: undefined, problems });
  expect(failure?.headline).toBe("Не удалось загрузить результаты по 12 задачам.");
  expect(failure?.diagnostic.split("\n")).toHaveLength(12);
  expect(
    sidebarFailure({ runsError: undefined, problems: [...problems, ...problems].slice(0, 21) })
      ?.headline,
  ).toBe("Не удалось загрузить результаты по 21 задаче.");
});
