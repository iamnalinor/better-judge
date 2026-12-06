import type { JSX } from "react";

import { render, screen } from "@testing-library/react";
import { MemoryRouter, type RouteObject } from "react-router";
import { describe, expect, it } from "vitest";

import { preloadMonaco } from "@better-judge/ui/monaco-preload";
import { createContestRoutes, reactRouterAdapter } from "@better-judge/ui/react-router";

const TestLayout = (): JSX.Element => <div data-testid="layout" />;

const collectRoutes = (routes: readonly RouteObject[]): RouteObject[] => {
  const flat: RouteObject[] = [];
  for (const route of routes) {
    flat.push(route);
    if (route.children !== undefined) {
      flat.push(...collectRoutes(route.children));
    }
  }
  return flat;
};

describe("createContestRoutes", () => {
  it("declares child routes statically and never returns children from route.lazy", async () => {
    const routes = createContestRoutes({
      basePath: "/ejudge/",
      layout: TestLayout,
      handle: { slot: "contests" },
    });

    expect(routes).toHaveLength(1);
    const root = routes[0];
    expect(root?.path).toBe("ejudge");
    expect(root?.Component).toBe(TestLayout);
    expect(root?.handle).toEqual({ slot: "contests" });
    expect(root?.children).toBeDefined();

    const childPaths = (root?.children ?? []).map((child) =>
      child.index === true ? "<index>" : child.path,
    );
    expect(childPaths).toEqual([
      "<index>",
      "login",
      ":contestId/:problemId",
      ":contestId/runs",
      ":contestId/runs/:runId",
      ":contestId/standings",
      "*",
    ]);

    const lazyLoaders = collectRoutes(routes).flatMap((route) =>
      typeof route.lazy === "function" ? [route.lazy] : [],
    );
    expect(lazyLoaders).toHaveLength(7);
    for (const load of lazyLoaders) {
      const resolved = await load();
      expect("children" in resolved).toBe(false);
      expect(resolved.Component).toBeTypeOf("function");
    }
  });

  it("returns flat child routes when no basePath, layout, or handle is provided", () => {
    const routes = createContestRoutes();
    expect(routes.length).toBeGreaterThanOrEqual(7);
    expect(routes[0]?.index).toBe(true);
  });
});

describe("reactRouterAdapter and monaco-preload", () => {
  it("renders links and exposes normalized basePath inside a react-router context", () => {
    const adapter = reactRouterAdapter("/ejudge/");
    expect(adapter.basePath).toBe("/ejudge");

    const Probe = (): JSX.Element => {
      const location = adapter.useLocation();
      const Link = adapter.Link;
      return (
        <div>
          <span data-testid="path">{location.pathname}</span>
          <Link to="/ejudge/login">Войти</Link>
        </div>
      );
    };

    render(
      <MemoryRouter initialEntries={["/ejudge/2401/runs"]}>
        <Probe />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("path")).toHaveTextContent("/ejudge/2401/runs");
    expect(screen.getByRole("link", { name: "Войти" })).toHaveAttribute("href", "/ejudge/login");
  });

  it("exposes a callable preloadMonaco stub", () => {
    expect(() => {
      preloadMonaco();
    }).not.toThrow();
  });
});
