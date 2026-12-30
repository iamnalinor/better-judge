import type { ComponentType } from "react";
import type { RouteObject } from "react-router";

import { CONTEST_ROUTE_PATTERNS, normalizeBasePath } from "../router/paths.ts";

export type CreateContestRoutesOptions = {
  readonly basePath?: string;
  readonly layout?: ComponentType;
  readonly login?: ComponentType;
  readonly contests?: ComponentType;
  readonly handle?: unknown;
};

const loginRoute = (component: CreateContestRoutesOptions["login"]): RouteObject =>
  component === undefined
    ? { path: CONTEST_ROUTE_PATTERNS.login, lazy: loadLogin }
    : { path: CONTEST_ROUTE_PATTERNS.login, Component: component };

const contestsRoute = (component: CreateContestRoutesOptions["contests"]): RouteObject =>
  component === undefined
    ? { index: true, lazy: loadContests }
    : { index: true, Component: component };

type LazyScreenResult = { readonly Component: ComponentType };

const loadContests = async (): Promise<LazyScreenResult> => {
  const mod = await import("../screens/contests/contests-view.tsx");
  return { Component: mod.ContestsView };
};

const loadLogin = async (): Promise<LazyScreenResult> => {
  const mod = await import("../screens/login/login-view.tsx");
  return { Component: mod.LoginView };
};

const loadProblem = async (): Promise<LazyScreenResult> => {
  const mod = await import("../screens/workspace/problem-workspace.tsx");
  return { Component: mod.ProblemWorkspace };
};

const loadRuns = async (): Promise<LazyScreenResult> => {
  const mod = await import("../screens/runs/runs-view.tsx");
  return { Component: mod.RunsView };
};

const loadRunDetail = async (): Promise<LazyScreenResult> => {
  const mod = await import("../screens/run-detail/run-detail-view.tsx");
  return { Component: mod.RunDetailView };
};

const loadStandings = async (): Promise<LazyScreenResult> => {
  const mod = await import("../screens/standings/standings-view.tsx");
  return { Component: mod.StandingsView };
};

const loadQuestions = async (): Promise<LazyScreenResult> => {
  const mod = await import("../screens/questions/questions-view.tsx");
  return { Component: mod.QuestionsView };
};

const loadNotFound = async (): Promise<LazyScreenResult> => {
  const mod = await import("../screens/not-found/not-found-view.tsx");
  return { Component: mod.NotFoundView };
};

/**
Builds static RouteObject children with lazy Component loaders.
React Router 8 forbids returning `children` from `route.lazy`, so the route tree is declared statically here.
*/
export const createContestRoutes = (options: CreateContestRoutesOptions = {}): RouteObject[] => {
  const children: RouteObject[] = [
    contestsRoute(options.contests),
    loginRoute(options.login),
    { path: CONTEST_ROUTE_PATTERNS.contest, lazy: loadProblem },
    { path: CONTEST_ROUTE_PATTERNS.problem, lazy: loadProblem },
    { path: CONTEST_ROUTE_PATTERNS.runs, lazy: loadRuns },
    { path: CONTEST_ROUTE_PATTERNS.run, lazy: loadRunDetail },
    { path: CONTEST_ROUTE_PATTERNS.standings, lazy: loadStandings },
    { path: CONTEST_ROUTE_PATTERNS.questions, lazy: loadQuestions },
    { path: "*", lazy: loadNotFound },
  ];

  const normalized = normalizeBasePath(options.basePath ?? "");
  const routePath = normalized.length > 0 ? normalized.slice(1) : undefined;
  const hasWrapper =
    routePath !== undefined || options.layout !== undefined || options.handle !== undefined;

  if (!hasWrapper) {
    return children;
  }

  return [
    {
      ...(routePath !== undefined && { path: routePath }),
      ...(options.layout !== undefined && { Component: options.layout }),
      ...(options.handle !== undefined && { handle: options.handle }),
      children,
    },
  ];
};
