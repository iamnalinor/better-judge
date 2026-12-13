import type { RouteObject } from "react-router";

import { type ComponentType, useCallback } from "react";

import type { RouterAdapter, RouterLinkProps } from "@better-judge/ui";

import { createContestRoutes, reactRouterAdapter } from "@better-judge/ui/react-router";

import { onSelectedStand } from "./live/target.ts";

const libraryRouter = reactRouterAdapter();
const LibraryLink = libraryRouter.Link;

const pathSegments = (path: string): readonly string[] =>
  path.startsWith("/") && !path.includes("//") ? path.slice(1).replace(/\/$/u, "").split("/") : [];

const toHostPath = (path: string): string => {
  const segments = pathSegments(path);
  const [contestId, section] = segments;
  if (contestId === undefined || contestId === "contests") {
    return path;
  }
  switch (segments.length) {
    case 1: {
      return /^\d+$/u.test(contestId) ? `/contests/${contestId}/problem` : path;
    }
    case 2: {
      return section === "runs" || section === "standings"
        ? `/contests${path}`
        : `/contests/${contestId}/problem/${section}`;
    }
    case 3: {
      return section === "runs" ? `/contests${path}` : path;
    }
    default: {
      return path;
    }
  }
};

const toLibraryPath = (path: string): string => {
  const segments = pathSegments(path);
  const [root, contestId, section, item] = segments;
  if (root !== "contests" || contestId === undefined) {
    return path;
  }
  if (section === "problem") {
    return item === undefined ? `/${contestId}` : `/${contestId}/${item}`;
  }
  return `/${segments.slice(1).join("/")}`;
};

const mapTarget = (target: string, mapPath: (path: string) => string): string => {
  const suffixStart = target.search(/[?#]/u);
  return suffixStart === -1
    ? mapPath(target)
    : mapPath(target.slice(0, suffixStart)) + target.slice(suffixStart);
};

const mapNext = (search: string, mapPath: (path: string) => string): string => {
  const params = new URLSearchParams(search);
  const next = params.get("next");
  if (next === null) {
    return search;
  }
  const mapped = mapTarget(next, mapPath);
  if (mapped === next) {
    return search;
  }
  params.set("next", mapped);
  return `?${params}`;
};

export const toMockHref = (target: string): string => {
  if (!target.startsWith("/login?")) {
    return mapTarget(target, toHostPath);
  }
  const suffix = target.slice("/login".length);
  const hashStart = suffix.indexOf("#");
  const search = hashStart === -1 ? suffix : suffix.slice(0, hashStart);
  const hash = hashStart === -1 ? "" : suffix.slice(hashStart);
  return `/login${mapNext(search, toHostPath)}${hash}`;
};

const MockLink = (props: RouterLinkProps) => (
  <LibraryLink {...props} to={onSelectedStand(toMockHref(props.to))} />
);

const useMockNavigate: RouterAdapter["useNavigate"] = () => {
  const navigate = libraryRouter.useNavigate();
  return useCallback(
    (to, options) => navigate(onSelectedStand(toMockHref(to)), options),
    [navigate],
  );
};

const loginSearch = (search: string): string => {
  const params = new URLSearchParams(search);
  return params.has("next") || params.has("contestId") || params.has("contest_id")
    ? mapNext(search, toLibraryPath)
    : "?next=%2F";
};

const useMockLocation: RouterAdapter["useLocation"] = () => {
  const location = libraryRouter.useLocation();
  return {
    ...location,
    pathname: toLibraryPath(location.pathname),
    search: location.pathname === "/login" ? loginSearch(location.search) : location.search,
  };
};

export const mockRouterAdapter: RouterAdapter = {
  ...libraryRouter,
  Link: MockLink,
  useNavigate: useMockNavigate,
  useLocation: useMockLocation,
};

const mapRoutes = (routes: readonly RouteObject[]): RouteObject[] => {
  const mapped: RouteObject[] = [];
  for (const route of routes) {
    if (route.index === true) {
      mapped.push(route);
      continue;
    }
    const { children, path } = route;
    if (path === ":contestId/:problemId?") {
      mapped.push(
        { ...route, path: "contests/:contestId/problem/:problemId?" },
        { ...route, path: "contests/:contestId" },
      );
      continue;
    }
    mapped.push({
      ...route,
      ...(path !== undefined && { path: toHostPath(`/${path}`).slice(1) }),
      ...(children !== undefined && { children: mapRoutes(children) }),
    });
  }
  return mapped;
};

export const createMockRoutes = (
  layout: ComponentType,
  options?: Pick<RouteObject, "ErrorBoundary" | "HydrateFallback" | "loader" | "shouldRevalidate">,
): RouteObject[] =>
  mapRoutes(createContestRoutes({ layout })).map((route) => ({
    ...route,
    ...options,
  }));
