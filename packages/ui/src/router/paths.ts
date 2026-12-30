/** The first segment of every contest route; `contestHref` and `parseContestPath` share it. */
const CONTESTS = "contests";

export const CONTEST_ROUTE_PATTERNS = {
  list: "",
  login: "login",
  contest: "contests/:contestId",
  problem: "contests/:contestId/problem/:problemId?",
  runs: "contests/:contestId/runs",
  run: "contests/:contestId/runs/:runId",
  standings: "contests/:contestId/standings",
  questions: "contests/:contestId/questions",
} as const;

const trimSlashes = (value: string): string => {
  const collapsed = value.replaceAll(/\/+/g, "/");
  let start = 0;
  let end = collapsed.length;
  while (start < end && collapsed[start] === "/") {
    start += 1;
  }
  while (end > start && collapsed[end - 1] === "/") {
    end -= 1;
  }
  return collapsed.slice(start, end);
};

/** Normalizes a host basePath to `""` (root) or `"/segment/..."` with no trailing or duplicate slashes. */
export const normalizeBasePath = (basePath: string): string => {
  const trimmed = trimSlashes(basePath.trim());
  return trimmed.length === 0 ? "" : `/${trimmed}`;
};

/** Joins a basePath and route segments into a clean path without duplicate slashes. */
export const joinContestPath = (basePath: string, ...segments: readonly string[]): string => {
  const parts: string[] = [];
  const normalizedBase = trimSlashes(basePath.trim());
  if (normalizedBase.length > 0) {
    parts.push(normalizedBase);
  }
  for (const segment of segments) {
    const cleaned = trimSlashes(segment);
    if (cleaned.length > 0) {
      parts.push(cleaned);
    }
  }
  return parts.length === 0 ? "/" : `/${parts.join("/")}`;
};

const encodeSegment = (value: string): string => encodeURIComponent(value);

export const contestHref = {
  list: (basePath = ""): string => joinContestPath(basePath),
  login: (basePath = ""): string => joinContestPath(basePath, "login"),
  problem: (basePath: string, contestId: string, problemId = ""): string =>
    problemId === ""
      ? joinContestPath(basePath, CONTESTS, encodeSegment(contestId))
      : joinContestPath(
          basePath,
          CONTESTS,
          encodeSegment(contestId),
          "problem",
          encodeSegment(problemId),
        ),
  runs: (basePath: string, contestId: string): string =>
    joinContestPath(basePath, CONTESTS, encodeSegment(contestId), "runs"),
  run: (basePath: string, contestId: string, runId: string): string =>
    joinContestPath(basePath, CONTESTS, encodeSegment(contestId), "runs", encodeSegment(runId)),
  standings: (basePath: string, contestId: string): string =>
    joinContestPath(basePath, CONTESTS, encodeSegment(contestId), "standings"),
  questions: (basePath: string, contestId: string): string =>
    joinContestPath(basePath, CONTESTS, encodeSegment(contestId), "questions"),
};

export type ParsedContestRoute =
  | { readonly kind: "list" }
  | { readonly kind: "login" }
  | { readonly kind: "problem"; readonly contestId: string; readonly problemId?: string }
  | { readonly kind: "questions"; readonly contestId: string }
  | { readonly kind: "run"; readonly contestId: string; readonly runId: string }
  | { readonly kind: "runs"; readonly contestId: string }
  | { readonly kind: "standings"; readonly contestId: string }
  | { readonly kind: "unknown" };

const safeDecode = (segment: string): string => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

const parseProblemRoute = (
  contestId: string,
  maybeProblem: string | undefined,
): ParsedContestRoute => {
  const problemId =
    maybeProblem === undefined || maybeProblem === "" ? undefined : safeDecode(maybeProblem);
  return problemId === undefined
    ? { kind: "problem", contestId }
    : { kind: "problem", contestId, problemId };
};

const parseRunsRoute = (contestId: string, parts: readonly string[]): ParsedContestRoute => {
  if (parts.length === 3) {
    return { kind: "runs", contestId };
  }
  if (parts.length !== 4) {
    return { kind: "unknown" };
  }
  const runId = parts[3];
  return runId === undefined || runId === ""
    ? { kind: "unknown" }
    : { kind: "run", contestId, runId: safeDecode(runId) };
};

const parseContestSubpath = (contestId: string, parts: readonly string[]): ParsedContestRoute => {
  if (parts.length === 2) {
    return { kind: "problem", contestId };
  }
  const section = parts[2];
  if (section === "problem" && parts.length <= 4) {
    return parseProblemRoute(contestId, parts[3]);
  }
  if (section === "runs") {
    return parseRunsRoute(contestId, parts);
  }
  if ((section === "standings" || section === "questions") && parts.length === 3) {
    return { kind: section, contestId };
  }
  return { kind: "unknown" };
};

const relativeRoutePath = (pathname: string, basePath: string): string | undefined => {
  const base = normalizeBasePath(basePath);
  const normalized = normalizeBasePath(pathname);
  if (base !== "" && normalized !== base && !normalized.startsWith(`${base}/`)) {
    return undefined;
  }
  return base === "" ? normalized.slice(1) : normalized.slice(base.length).replace(/^\//u, "");
};

/** Parses a host pathname relative to `basePath` into a typed Better Judge route. */
export const parseContestPath = (pathname: string, basePath = ""): ParsedContestRoute => {
  const relative = relativeRoutePath(pathname, basePath);
  if (relative === undefined) {
    return { kind: "unknown" };
  }
  if (relative === "") {
    return { kind: "list" };
  }
  const parts = relative.split("/");
  if (parts.length === 1 && parts[0] === "login") {
    return { kind: "login" };
  }
  if (parts[0] === CONTESTS && parts[1] !== undefined && parts[1] !== "") {
    return parseContestSubpath(safeDecode(parts[1]), parts);
  }
  return { kind: "unknown" };
};
