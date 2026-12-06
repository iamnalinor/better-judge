import { render } from "@testing-library/react";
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
