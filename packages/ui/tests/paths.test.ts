import { describe, expect, it } from "vitest";

import {
  CONTEST_ROUTE_PATTERNS,
  contestHref,
  joinContestPath,
  normalizeBasePath,
} from "@better-judge/ui";

describe("normalizeBasePath and joinContestPath", () => {
  it("normalizes empty, root, leading, trailing and duplicate slashes", () => {
    expect(normalizeBasePath("")).toBe("");
    expect(normalizeBasePath("/")).toBe("");
    expect(normalizeBasePath("///")).toBe("");
    expect(normalizeBasePath("ejudge")).toBe("/ejudge");
    expect(normalizeBasePath("/ejudge")).toBe("/ejudge");
    expect(normalizeBasePath("/ejudge/")).toBe("/ejudge");
    expect(normalizeBasePath("///ejudge///")).toBe("/ejudge");
    expect(normalizeBasePath("/a//b/")).toBe("/a/b");
  });

  it("never produces double slashes", () => {
    expect(joinContestPath("", "")).toBe("/");
    expect(joinContestPath("/", "/")).toBe("/");
    expect(joinContestPath("/ejudge/", "/login/")).toBe("/ejudge/login");
    expect(joinContestPath("/ejudge///", "//2401//", "/runs/")).toBe("/ejudge/2401/runs");
  });
});

describe("contestHref and patterns", () => {
  it("exposes expected relative route patterns", () => {
    expect(CONTEST_ROUTE_PATTERNS).toEqual({
      list: "",
      login: "login",
      contest: "contests/:contestId",
      problem: "contests/:contestId/problem/:problemId?",
      runs: "contests/:contestId/runs",
      run: "contests/:contestId/runs/:runId",
      standings: "contests/:contestId/standings",
      questions: "contests/:contestId/questions",
    });
  });

  it("builds hrefs with and without basePath slashes", () => {
    for (const base of ["", "/"]) {
      expect(contestHref.list(base)).toBe("/");
      expect(contestHref.login(base)).toBe("/login");
      expect(contestHref.problem(base, "2401")).toBe("/contests/2401");
      expect(contestHref.problem(base, "2401", "13")).toBe("/contests/2401/problem/13");
      expect(contestHref.runs(base, "2401")).toBe("/contests/2401/runs");
      expect(contestHref.run(base, "2401", "47")).toBe("/contests/2401/runs/47");
      expect(contestHref.standings(base, "2401")).toBe("/contests/2401/standings");
      expect(contestHref.questions(base, "2401")).toBe("/contests/2401/questions");
    }

    for (const base of ["ejudge", "/ejudge", "/ejudge/", "///ejudge///"]) {
      expect(contestHref.list(base)).toBe("/ejudge");
      expect(contestHref.login(base)).toBe("/ejudge/login");
      expect(contestHref.problem(base, "2401")).toBe("/ejudge/contests/2401");
      expect(contestHref.problem(base, "2401", "A")).toBe("/ejudge/contests/2401/problem/A");
      expect(contestHref.runs(base, "2401")).toBe("/ejudge/contests/2401/runs");
      expect(contestHref.run(base, "2401", "47")).toBe("/ejudge/contests/2401/runs/47");
      expect(contestHref.standings(base, "2401")).toBe("/ejudge/contests/2401/standings");
      expect(contestHref.questions(base, "2401")).toBe("/ejudge/contests/2401/questions");
    }
  });

  it("encodes special characters in dynamic segments", () => {
    expect(contestHref.problem("/ejudge/", "c/1", "p 2")).toBe(
      "/ejudge/contests/c%2F1/problem/p%202",
    );
  });
});
