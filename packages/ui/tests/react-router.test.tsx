import type { JSX } from "react";

import { render, screen } from "@testing-library/react";
import { MemoryRouter, type RouteObject } from "react-router";
import { describe, expect, it } from "vitest";

import { preloadMonaco } from "@better-judge/ui/monaco-preload";
import { createContestRoutes, reactRouterAdapter } from "@better-judge/ui/react-router";
import {
  ContestsView,
  LoginView,
  NotFoundView,
  ProblemWorkspace,
  QuestionsView,
  RunDetailView,
  RunsView,
  StandingsView,
} from "@better-judge/ui/screens";

import { createMockRouter } from "./support/mock-provider.ts";

const TestLayout = (): JSX.Element => <div data-testid="layout" />;

const ROUTE_SCREENS = [
  ["<index>", ContestsView],
  ["login", LoginView],
  ["contests/:contestId", ProblemWorkspace],
  ["contests/:contestId/problem/:problemId?", ProblemWorkspace],
  ["contests/:contestId/runs", RunsView],
  ["contests/:contestId/runs/:runId", RunDetailView],
  ["contests/:contestId/standings", StandingsView],
  ["contests/:contestId/questions", QuestionsView],
  ["*", NotFoundView],
] as const;

const routePaths = (routes: readonly RouteObject[]): (string | undefined)[] =>
  routes.map((route) => (route.index === true ? "<index>" : route.path));

const assertLazyScreens = async (children: readonly RouteObject[]): Promise<void> => {
  for (const [index, [path, screenComponent]] of ROUTE_SCREENS.entries()) {
    const load = children[index]?.lazy;
    if (typeof load !== "function") {
      throw new TypeError(`Missing loader for ${path}`);
    }
    const resolved = await load();
    expect(resolved).not.toHaveProperty("children");
    expect(resolved.Component).toBe(screenComponent);
  }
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
    const children = root?.children ?? [];
    expect(routePaths(children)).toEqual(ROUTE_SCREENS.map(([path]) => path));

    await assertLazyScreens(children);
  });

  it("returns flat child routes when no basePath, layout, or handle is provided", () => {
    const routes = createContestRoutes();
    expect(routes).toHaveLength(ROUTE_SCREENS.length);
    expect(routePaths(routes)).toEqual(ROUTE_SCREENS.map(([path]) => path));
    expect(routes.every((route) => route.children === undefined)).toBe(true);
  });
});

const AdapterProbe = ({
  adapter,
}: {
  readonly adapter: ReturnType<typeof reactRouterAdapter>;
}): JSX.Element => {
  const location = adapter.useLocation();
  const Link = adapter.Link;
  return (
    <div>
      <span data-testid="path">{location.pathname}</span>
      <Link to="/ejudge/login">Войти</Link>
    </div>
  );
};

describe("reactRouterAdapter and monaco-preload", () => {
  it("renders links and exposes normalized basePath inside a react-router context", () => {
    const adapter = reactRouterAdapter("/ejudge/");
    expect(adapter.basePath).toBe("/ejudge");
    const mock = createMockRouter("/ejudge/");
    expect(mock.basePath).toBe(adapter.basePath);
    expect(mock.useLocation().pathname).toBe(adapter.basePath);

    render(
      <MemoryRouter initialEntries={["/ejudge/contests/2401/runs"]}>
        <AdapterProbe adapter={adapter} />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("path")).toHaveTextContent("/ejudge/contests/2401/runs");
    expect(screen.getByRole("link", { name: "Войти" })).toHaveAttribute("href", "/ejudge/login");
  });

  it("exposes a callable preloadMonaco stub", () => {
    expect(() => {
      preloadMonaco();
    }).not.toThrow();
  });
});
