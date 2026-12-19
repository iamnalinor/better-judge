import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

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
