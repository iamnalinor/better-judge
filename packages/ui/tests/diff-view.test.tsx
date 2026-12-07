import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { DiffView } from "@better-judge/ui/local-run";

import * as diff from "../src/local-run/diff.ts";

it("reuses the diff and statistics for unchanged output", () => {
  const lines = vi.spyOn(diff, "diffText");
  const stats = vi.spyOn(diff, "diffStat");
  try {
    const { rerender } = render(<DiffView actual="A" expected="B" />);
    rerender(<DiffView actual="A" className="mt-2" expected="B" />);
    expect(lines).toHaveBeenCalledTimes(1);
    expect(stats).toHaveBeenCalledTimes(1);
    rerender(<DiffView actual="B" expected="B" />);
    expect(lines).toHaveBeenCalledTimes(2);
    expect(stats).toHaveBeenCalledTimes(2);
  } finally {
    vi.restoreAllMocks();
  }
});

it("highlights a whole inserted line and only the changed characters of a matched line", () => {
  render(<DiffView actual={"header\nalpha=3\nbeta=4"} expected={"alpha=1\nbeta=2"} />);

  expect(screen.getByText("header")).toHaveClass("bj-tone-bad");
  expect(screen.getByText("4")).toHaveClass("bj-tone-bad");
  expect(screen.getAllByText("beta=")[0]).not.toHaveClass("bj-tone-ok");
  expect(screen.getAllByText("beta=")[1]).not.toHaveClass("bj-tone-bad");
});
