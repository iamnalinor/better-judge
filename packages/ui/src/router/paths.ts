export const CONTEST_ROUTE_PATTERNS = {
  list: "",
  login: "login",
  problem: ":contestId/:problemId",
  runs: ":contestId/runs",
  run: ":contestId/runs/:runId",
  standings: ":contestId/standings",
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
  problem: (basePath: string, contestId: string, problemId: string): string =>
    joinContestPath(basePath, encodeSegment(contestId), encodeSegment(problemId)),
  runs: (basePath: string, contestId: string): string =>
    joinContestPath(basePath, encodeSegment(contestId), "runs"),
  run: (basePath: string, contestId: string, runId: string): string =>
    joinContestPath(basePath, encodeSegment(contestId), "runs", encodeSegment(runId)),
  standings: (basePath: string, contestId: string): string =>
    joinContestPath(basePath, encodeSegment(contestId), "standings"),
};
