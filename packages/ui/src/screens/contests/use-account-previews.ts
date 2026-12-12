import { useQueries } from "@tanstack/react-query";
import { useMemo } from "react";

import {
  type ContestSession,
  type ContestStatus,
  type ContestSummary,
  type DeadlineNote,
  isProviderError,
  type ProblemId,
  type RunSummary,
  type UserIdentity,
} from "@better-judge/contract";

import { useContestApp } from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";
import { variantProblems } from "../parts/variant-problems.ts";

type Preview = {
  readonly status: ContestStatus;
  readonly runs: readonly RunSummary[] | undefined;
  readonly deadlines: readonly DeadlineNote[];
};

export type ContestPreview = {
  readonly data: Preview | undefined;
  readonly isError: boolean;
};

const PREVIEW_FRESH_MS = 15_000;

/** Two rows at a time, including their status, runs and optional adapter reads. */
const previewQueue = () => {
  const slots = new Map<number, Promise<unknown>>();
  let next = 0;
  return async <T>(load: () => Promise<T>): Promise<T> => {
    const slot = next++ % 2;
    const run = async () => {
      await slots.get(slot);
      return await load();
    };
    const pending = run();
    slots.set(slot, Promise.allSettled([pending]));
    return await pending;
  };
};

const visibleRuns = (
  runs: PromiseSettledResult<readonly RunSummary[]>,
  visible: ReadonlySet<ProblemId>,
): readonly RunSummary[] | undefined => {
  if (runs.status === "fulfilled") {
    return runs.value.filter((run) => visible.has(run.problemId));
  }
  if (isProviderError(runs.reason) && runs.reason.kind === "sessionExpired") {
    throw runs.reason;
  }
  return undefined;
};

const loadPreview = async (session: ContestSession, signal?: AbortSignal): Promise<Preview> => {
  const summary = (session.catalogStatus ?? session.status)(signal);
  const loadVariant = async () => {
    const { problems } = await summary;
    return await session.variant?.load(signal, problems);
  };
  const [status, runs, variant, deadlines] = await Promise.allSettled([
    summary,
    session.runs({}, signal),
    loadVariant(),
    session.deadlines?.load(signal),
  ]);
  if (status.status === "rejected") {
    throw status.reason;
  }
  const problems = variantProblems(
    status.value.problems,
    variant.status === "fulfilled" ? variant.value : undefined,
  );
  const visible = new Set(problems.map(({ id }) => id));
  return {
    status: { ...status.value, problems },
    runs: visibleRuns(runs, visible),
    deadlines:
      deadlines.status === "fulfilled"
        ? (deadlines.value ?? []).filter(
            (note) => note.problemId === undefined || visible.has(note.problemId),
          )
        : [],
  };
};

export const useAccountPreviews = (
  contests: readonly ContestSummary[],
  user: undefined | UserIdentity,
): ReadonlyMap<string, ContestPreview> => {
  const app = useContestApp();
  const schedule = useMemo(() => previewQueue(), []);
  const queries = useQueries({
    queries:
      user === undefined
        ? []
        : contests.map(({ ref }) => ({
            queryKey: [...contestQueryKeys.contestScope(ref), user.id, "catalogPreview"],
            retry: false,
            staleTime: PREVIEW_FRESH_MS,
            queryFn: async ({ signal }: { signal: AbortSignal }): Promise<Preview> =>
              await schedule(async () => {
                signal.throwIfAborted();
                await app.account?.enter(ref);
                signal.throwIfAborted();
                if (app.account?.getUser() !== user) {
                  throw new DOMException("Contest load cancelled", "AbortError");
                }
                return await app.runWithSession(ref, loadPreview, {
                  signal,
                  retryOnSessionExpired: true,
                });
              }),
          })),
  });
  return new Map(
    contests.flatMap(({ ref }, index) => {
      const query = queries[index];
      return query === undefined ? [] : [[ref.contestId, query]];
    }),
  );
};
