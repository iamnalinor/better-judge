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

import { useActiveUser, useContestApp } from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";
import { variantProblems } from "../parts/variant-problems.ts";

type Preview = {
  readonly status: ContestStatus;
  readonly runs: readonly RunSummary[] | undefined;
  readonly deadlines: readonly DeadlineNote[];
};

type UnfilteredPreview = Preview & {
  readonly variant: readonly ProblemId[] | undefined;
  readonly requiresName: boolean;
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

const settledRuns = (
  runs: PromiseSettledResult<readonly RunSummary[]>,
): readonly RunSummary[] | undefined => {
  if (runs.status === "fulfilled") {
    return runs.value;
  }
  if (isProviderError(runs.reason) && runs.reason.kind === "sessionExpired") {
    throw runs.reason;
  }
  return undefined;
};

const hasName = (user: undefined | UserIdentity): boolean =>
  user !== undefined && user.displayName.trim() !== "" && user.displayName !== user.login;

const loadPreview = async (
  session: ContestSession,
  signal?: AbortSignal,
): Promise<UnfilteredPreview> => {
  const requiresName = session.variant !== undefined && !hasName(session.user);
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
  return {
    status: status.value,
    runs: settledRuns(runs),
    variant: variant.status === "fulfilled" ? variant.value : undefined,
    deadlines: deadlines.status === "fulfilled" ? (deadlines.value ?? []) : [],
    requiresName,
  };
};

const selectVariant = (data: UnfilteredPreview, namedVariant?: readonly ProblemId[]): Preview => {
  const problems = variantProblems(data.status.problems, namedVariant ?? data.variant);
  const visible = new Set(problems.map(({ id }) => id));
  return {
    status: { ...data.status, problems },
    runs: data.runs?.filter((run) => visible.has(run.problemId)),
    deadlines: data.deadlines.filter(
      (note) => note.problemId === undefined || visible.has(note.problemId),
    ),
  };
};

export const useAccountPreviews = (
  contests: readonly ContestSummary[],
  user: undefined | UserIdentity,
): ReadonlyMap<string, ContestPreview> => {
  const app = useContestApp();
  const name = useActiveUser();
  const schedule = useMemo(() => previewQueue(), []);
  const queries = useQueries({
    queries:
      user === undefined
        ? []
        : contests.map(({ ref }) => ({
            queryKey: [...contestQueryKeys.contestScope(ref), user.id, "catalogPreview"],
            retry: false,
            staleTime: PREVIEW_FRESH_MS,
            queryFn: async ({ signal }: { signal: AbortSignal }): Promise<UnfilteredPreview> =>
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
  // Earlier rows can finish before another contest supplies the same account's name.
  // Reapply just the variant, using the initially loaded problems and runs.
  const refinements = useQueries({
    queries: contests.map(({ ref }, index) => {
      const data = queries[index]?.data;
      return {
        queryKey: [
          ...contestQueryKeys.contestScope(ref),
          user?.id ?? "",
          "catalogVariant",
          name?.displayName ?? "",
        ],
        enabled: user !== undefined && hasName(name) && data?.requiresName === true,
        staleTime: PREVIEW_FRESH_MS,
        queryFn: async ({ signal }: { signal: AbortSignal }) => {
          const variant = await app.runWithSession(
            ref,
            async (session, sig) => await session.variant?.load(sig, data?.status.problems),
            { signal },
          );
          return variant ?? null;
        },
      };
    }),
  });
  return new Map(
    contests.flatMap(({ ref }, index) => {
      const query = queries[index];
      if (query === undefined) {
        return [];
      }
      const variant = refinements[index];
      const data =
        query.data === undefined ||
        (query.data.requiresName && hasName(name) && variant?.isPending === true)
          ? undefined
          : selectVariant(query.data, variant?.data ?? undefined);
      return [[ref.contestId, { data, isError: query.isError }]];
    }),
  );
};
