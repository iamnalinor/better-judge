import { useEffect, useState } from "react";

import type { ContestRef, RunSummary } from "@better-judge/contract";

import { RUNS_PER_PAGE } from "./runs-table.tsx";

const seenKey = (ref: ContestRef, userId = ""): string =>
  `bj:runs-seen:${JSON.stringify([ref.instance.origin, ref.instance.entryPath, ref.contestId, userId])}`;

const readSeen = (key: string): null | number => {
  try {
    const value = Number(sessionStorage.getItem(key));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
};

/**
The newest submission the list has shown in this tab: anything above it is new and flashes.
A contest not opened in this tab yet starts from what exists now.
*/
export const useSeenThrough = (
  contestRef: ContestRef,
  orderedRuns: readonly RunSummary[],
  { requestedPage, userId }: { readonly requestedPage: number; readonly userId?: string },
): number => {
  const pageStart =
    Math.min(requestedPage, Math.max(0, Math.ceil(orderedRuns.length / RUNS_PER_PAGE) - 1)) *
    RUNS_PER_PAGE;
  const newestOnPage = orderedRuns[pageStart]?.submittedAt ?? 0;
  const newestOverall = orderedRuns[0]?.submittedAt ?? 0;
  const key = seenKey(contestRef, userId);
  const [state, setState] = useState(() => ({ key, seen: readSeen(key) ?? newestOverall }));
  if (state.key !== key) {
    setState({ key, seen: readSeen(key) ?? newestOverall });
  }
  const seen = state.seen;
  useEffect(() => {
    if (newestOnPage <= seen) {
      return;
    }
    try {
      sessionStorage.setItem(key, String(newestOnPage));
    } catch {
      // Flashing is cosmetic; the list works without storage.
    }
  }, [key, newestOnPage, seen]);
  return seen;
};
