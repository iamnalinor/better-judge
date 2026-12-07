import { matchRoutes } from "react-router";
import { describe, expect, it } from "vitest";

import { createMockRoutes, toMockHref } from "../src/mock-routes.tsx";

describe("mock host routes", () => {
  it.each([
    ["/1", "/contests/1/problem"],
    ["/1/4?tab=runs&run=42#statement", "/contests/1/problem/4?tab=runs&run=42#statement"],
    ["/1/runs", "/contests/1/runs"],
    ["/1/runs/42", "/contests/1/runs/42"],
    ["/1/standings", "/contests/1/standings"],
  ])("maps %s to %s and registers a lazy route", (libraryHref, hostHref) => {
    expect(toMockHref(libraryHref)).toBe(hostHref);
    const matches = matchRoutes(
      createMockRoutes(() => null),
      hostHref,
    );
    expect(matches?.at(-1)?.route).toHaveProperty("lazy", expect.any(Function));
    expect(matches?.at(-1)?.route.path).not.toBe("*");
  });

  it("preserves the query and fragment of a login return target", () => {
    const next = "/1/4?tab=runs#statement";
    const mapped = toMockHref(`/login?contestId=1&next=${encodeURIComponent(next)}`);
    const url = new URL(mapped, "http://localhost");
    expect(url.pathname).toBe("/login");
    expect(url.searchParams.get("contestId")).toBe("1");
    expect(url.searchParams.get("next")).toBe("/contests/1/problem/4?tab=runs#statement");
  });
});
