import type { ComponentType } from "react";
import type { RouteObject } from "react-router";

import { CONTEST_ROUTE_PATTERNS, normalizeBasePath } from "../router/paths.ts";

export type CreateContestRoutesOptions = {
  readonly basePath?: string;
  readonly layout?: ComponentType;
  readonly handle?: unknown;
};

type LazyScreenResult = { readonly Component: ComponentType };

const loadContests = async (): Promise<LazyScreenResult> => {
  const mod = await import("./placeholder-screens.tsx");
  return { Component: mod.ContestsScreenStub };
};

const loadLogin = async (): Promise<LazyScreenResult> => {
  const mod = await import("./placeholder-screens.tsx");
  return { Component: mod.LoginScreenStub };
};

const loadProblem = async (): Promise<LazyScreenResult> => {
  const mod = await import("./placeholder-screens.tsx");
  return { Component: mod.ProblemScreenStub };
};

const loadRuns = async (): Promise<LazyScreenResult> => {
  const mod = await import("./placeholder-screens.tsx");
  return { Component: mod.RunsScreenStub };
};

const loadRunDetail = async (): Promise<LazyScreenResult> => {
  const mod = await import("./placeholder-screens.tsx");
  return { Component: mod.RunDetailScreenStub };
};

const loadStandings = async (): Promise<LazyScreenResult> => {
  const mod = await import("./placeholder-screens.tsx");
  return { Component: mod.StandingsScreenStub };
};

const loadNotFound = async (): Promise<LazyScreenResult> => {
  const mod = await import("./placeholder-screens.tsx");
  return { Component: mod.NotFoundScreenStub };
};

/**
Builds static RouteObject children with lazy Component loaders.
React Router 8 forbids returning `children` from `route.lazy`, so the route tree is declared statically here.
*/
export const createContestRoutes = (options: CreateContestRoutesOptions = {}): RouteObject[] => {
  const children: RouteObject[] = [
    { index: true, lazy: loadContests },
    { path: CONTEST_ROUTE_PATTERNS.login, lazy: loadLogin },
    { path: CONTEST_ROUTE_PATTERNS.problem, lazy: loadProblem },
    { path: CONTEST_ROUTE_PATTERNS.runs, lazy: loadRuns },
    { path: CONTEST_ROUTE_PATTERNS.run, lazy: loadRunDetail },
    { path: CONTEST_ROUTE_PATTERNS.standings, lazy: loadStandings },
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
