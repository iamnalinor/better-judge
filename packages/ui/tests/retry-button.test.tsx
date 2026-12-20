import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { RetryButton } from "@better-judge/ui";

const optional = <T,>(value: T): T | undefined => value;

// Hosts compile with exactOptionalPropertyTypes and pass handlers that may be missing.
it("accepts a handler and a retry moment that may be undefined", () => {
  const onClick = optional(() => {
    // Nothing to repeat in this check.
  });
  render(<RetryButton onClick={onClick} retryAt={optional(0)} />);
  expect(screen.getByRole("button", { name: "Повторить" })).toBeEnabled();
});

it("keeps a pending click locked when the retry deadline disappears", async () => {
  const attempt = Promise.withResolvers<undefined>();
  const onClick = vi.fn(() => attempt.promise);
  const view = render(<RetryButton onClick={onClick} retryAt={Date.now() - 1000} />);
  const button = screen.getByRole("button");
  fireEvent.click(button);
  const icon = button.querySelector("svg");
  expect(icon).toHaveClass("bj-spin");

  view.rerender(<RetryButton onClick={onClick} />);
  const current = screen.getByRole("button");
  fireEvent.click(current);
  expect(onClick).toHaveBeenCalledOnce();
  expect(current).toBeDisabled();
  expect(current).toHaveAttribute("aria-busy", "true");
  expect(current.querySelector("svg")).toBe(icon);
  expect(icon).toHaveClass("bj-spin");

  await act(async () => {
    attempt.resolve(undefined);
    await attempt.promise;
  });
  expect(current).toBeEnabled();
  expect(icon).not.toHaveClass("bj-spin");
});

it("replaces a running countdown and clears it immediately when no wait remains", () => {
  vi.useFakeTimers();
  try {
    const now = Date.now();
    const view = render(<RetryButton retryAt={now + 10_000} />);
    const button = screen.getByRole("button");
    expect(button).toHaveTextContent("Повторить через 10 с");
    view.rerender(<RetryButton retryAt={now + 3000} />);
    expect(button).toHaveTextContent("Повторить через 3 с");
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(button).toHaveTextContent("Повторить через 2 с");
    view.rerender(<RetryButton />);
    expect(button).toBeEnabled();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
