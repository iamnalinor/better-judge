import { fireEvent, render, screen } from "@testing-library/react";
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

it("bounds the DOM for 12,000 lines and reveals changes when scrolling", () => {
  const prefix = `first\n${"x\n".repeat(11_998)}`;
  const { container, rerender } = render(
    <DiffView actual={`${prefix}actual`} expected={`${prefix}expected`} />,
  );
  expect(container.querySelectorAll("*").length).toBeLessThan(600);
  expect(screen.getByText("+1")).toBeInTheDocument();
  const viewport = screen.getByRole("list");
  Object.defineProperty(viewport, "scrollHeight", { value: 12_001 * 20 });
  fireEvent.scroll(viewport, { target: { scrollTop: 11_990 * 20 } });
  expect(screen.getByText("actual")).toBeInTheDocument();
  expect(screen.getByText("expected")).toBeInTheDocument();
  expect(container.querySelectorAll("*").length).toBeLessThan(600);
  // jsdom has no layout. Simulate the browser clamping scrollTop without a scroll event.
  Object.defineProperty(viewport, "scrollTop", { value: 0 });
  rerender(<DiffView actual="short" expected="output" />);
  expect(screen.getByText("short")).toBeInTheDocument();
  rerender(<DiffView actual={`${prefix}actual`} expected={`${prefix}expected`} />);
  expect(screen.getByRole("list").scrollTop).toBe(0);
  expect(screen.getByText("first")).toBeInTheDocument();
  expect(container.querySelectorAll("*").length).toBeLessThan(600);
});
