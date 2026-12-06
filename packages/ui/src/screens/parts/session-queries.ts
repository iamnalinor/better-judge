import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import {
  problemId as brandProblemId,
  runId as brandRunId,
  type ContestRef,
  type ContestStatus,
  type DeadlineNote,
  type ProblemDetails,
  type ProblemId,
  type RunDetails,
  type RunId,
  type RunSummary,
  type Standings,
  type Statement,
  type Verdict,
} from "@better-judge/contract";

import { useContestApp, useSession, useSessionUser } from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";
import { useIsDocumentVisible } from "./use-now.ts";
import { isPollableVerdict, nextRunPollDelayMs, type RunPollDelay } from "./verdict-format.ts";

const pollerQueues = new Map<string, symbol[]>();
const pollerListeners = new Set<() => void>();

const notifyPollers = (): void => {
  for (const listener of pollerListeners) {
    listener();
  }
};

const subscribePollers = (listener: () => void): (() => void) => {
  pollerListeners.add(listener);
  return () => {
    pollerListeners.delete(listener);
  };
};

/** Ensures at most one active polling timer per run key even when multiple views observe the same run. */
const useIsPollerOwner = (key: null | string): boolean => {
  const [token] = useState(() => Symbol("poller"));

  useEffect(() => {
    if (key === null) {
      return;
    }
    const queue = pollerQueues.get(key) ?? [];
    queue.push(token);
    pollerQueues.set(key, queue);
    notifyPollers();
    return () => {
      const current = pollerQueues.get(key);
      if (current === undefined) {
        return;
      }
      const next = current.filter((item) => item !== token);
      if (next.length === 0) {
        pollerQueues.delete(key);
      } else {
        pollerQueues.set(key, next);
      }
      notifyPollers();
    };
  }, [key, token]);

  return useSyncExternalStore(
    subscribePollers,
    () => key !== null && pollerQueues.get(key)?.[0] === token,
    () => false,
  );
};

export const useContestRef = (contestId: string | undefined): ContestRef | undefined => {
  const app = useContestApp();
  return useMemo(
    () => (contestId === undefined ? undefined : { instance: app.instance, contestId }),
    [app.instance, contestId],
  );
};

const fallbackRef = (origin: string, entryPath: string): ContestRef => ({
  instance: { origin, entryPath },
  contestId: "",
});

export const useContestStatusQuery = (
  ref: ContestRef | undefined,
): UseQueryResult<ContestStatus> => {
  const app = useContestApp();
  const safeRef = ref ?? fallbackRef(app.instance.origin, app.instance.entryPath);
  const user = useSessionUser(safeRef);
  const isEnabled = ref !== undefined && user !== undefined;
  return useQuery({
    queryKey: contestQueryKeys.status(safeRef, user?.id ?? ""),
    enabled: isEnabled,
    queryFn: async ({ signal }) =>
      await app.runWithSession(safeRef, async (session, sig) => await session.status(sig), {
        retryOnSessionExpired: true,
        signal,
      }),
  });
};

export const useProblemQuery = (
  ref: ContestRef | undefined,
  problemId: ProblemId | undefined,
): UseQueryResult<ProblemDetails> => {
  const app = useContestApp();
  const safeRef = ref ?? fallbackRef(app.instance.origin, app.instance.entryPath);
  const user = useSessionUser(safeRef);
  const safeProblemId = problemId ?? brandProblemId("");
  const isEnabled = ref !== undefined && user !== undefined && problemId !== undefined;
  return useQuery({
    queryKey: contestQueryKeys.problem(safeRef, user?.id ?? "", safeProblemId),
    enabled: isEnabled,
    queryFn: async ({ signal }) =>
      await app.runWithSession(
        safeRef,
        async (session, sig) => await session.problem(safeProblemId, sig),
        { retryOnSessionExpired: true, signal },
      ),
  });
};

export const useStatementQuery = (
  ref: ContestRef | undefined,
  problemId: ProblemId | undefined,
): UseQueryResult<Statement> => {
  const app = useContestApp();
  const safeRef = ref ?? fallbackRef(app.instance.origin, app.instance.entryPath);
  const user = useSessionUser(safeRef);
  const safeProblemId = problemId ?? brandProblemId("");
  const isEnabled = ref !== undefined && user !== undefined && problemId !== undefined;
  return useQuery({
    queryKey: contestQueryKeys.statement(safeRef, user?.id ?? "", safeProblemId),
    enabled: isEnabled,
    queryFn: async ({ signal }) =>
      await app.runWithSession(
        safeRef,
        async (session, sig) => await session.statement(safeProblemId, sig),
        { retryOnSessionExpired: true, signal },
      ),
  });
};

export const useRunsQuery = (
  ref: ContestRef | undefined,
  problemId?: ProblemId,
): UseQueryResult<readonly RunSummary[]> => {
  const app = useContestApp();
  const safeRef = ref ?? fallbackRef(app.instance.origin, app.instance.entryPath);
  const user = useSessionUser(safeRef);
  const isEnabled = ref !== undefined && user !== undefined;
  return useQuery({
    queryKey: contestQueryKeys.runs(safeRef, user?.id ?? "", problemId),
    enabled: isEnabled,
    queryFn: async ({ signal }) =>
      await app.runWithSession(
        safeRef,
        async (session, sig) =>
          await session.runs(problemId === undefined ? {} : { problemId }, sig),
        { retryOnSessionExpired: true, signal },
      ),
  });
};

export const useDeadlinesQuery = (
  ref: ContestRef | undefined,
): UseQueryResult<readonly DeadlineNote[]> => {
  const app = useContestApp();
  const safeRef = ref ?? fallbackRef(app.instance.origin, app.instance.entryPath);
  const session = useSession(safeRef);
  const isEnabled = ref !== undefined && session?.deadlines !== undefined;
  return useQuery({
    queryKey: contestQueryKeys.deadlines(safeRef, session?.user.id ?? ""),
    enabled: isEnabled,
    queryFn: async ({ signal }) =>
      await app.runWithSession(
        safeRef,
        async (active, sig) =>
          active.deadlines === undefined ? [] : await active.deadlines.load(sig),
        { retryOnSessionExpired: true, signal },
      ),
  });
};

export const useVariantQuery = (
  ref: ContestRef | undefined,
): UseQueryResult<readonly ProblemId[]> => {
  const app = useContestApp();
  const safeRef = ref ?? fallbackRef(app.instance.origin, app.instance.entryPath);
  const session = useSession(safeRef);
  const isEnabled = ref !== undefined && session?.variant !== undefined;
  return useQuery({
    queryKey: contestQueryKeys.variant(safeRef, session?.user.id ?? ""),
    enabled: isEnabled,
    queryFn: async ({ signal }) =>
      await app.runWithSession(
        safeRef,
        async (active, sig) => (active.variant === undefined ? [] : await active.variant.load(sig)),
        { retryOnSessionExpired: true, signal },
      ),
  });
};

export const useStandingsQuery = (ref: ContestRef | undefined): UseQueryResult<Standings> => {
  const app = useContestApp();
  const safeRef = ref ?? fallbackRef(app.instance.origin, app.instance.entryPath);
  const session = useSession(safeRef);
  const isEnabled = ref !== undefined && session?.standings !== undefined;
  return useQuery({
    queryKey: contestQueryKeys.standings(safeRef, session?.user.id ?? ""),
    enabled: isEnabled,
    queryFn: async ({ signal }) =>
      await app.runWithSession(
        safeRef,
        async (active, sig) => {
          if (active.standings === undefined) {
            throw new Error("Standings feature is unavailable");
          }
          return await active.standings.load(sig);
        },
        { retryOnSessionExpired: true, signal },
      ),
  });
};

const toRunSummary = (details: RunDetails): RunSummary => ({
  id: details.id,
  problemId: details.problemId,
  submittedAt: details.submittedAt,
  verdict: details.verdict,
  ...(details.languageId !== undefined && { languageId: details.languageId }),
  ...(details.timeMs !== undefined && { timeMs: details.timeMs }),
  ...(details.memoryBytes !== undefined && { memoryBytes: details.memoryBytes }),
  ...(details.failedTest !== undefined && { failedTest: details.failedTest }),
  ...(details.passedTests !== undefined && { passedTests: details.passedTests }),
  ...(details.score !== undefined && { score: details.score }),
});

const computePollDelay = (
  canPoll: boolean,
  verdict: undefined | Verdict,
  dataUpdateCount: number,
): RunPollDelay =>
  !canPoll || verdict === undefined || !isPollableVerdict(verdict)
    ? null
    : nextRunPollDelayMs(verdict, Math.max(0, dataUpdateCount - 1));

const buildPollerKey = (
  ref: ContestRef,
  userId: string | undefined,
  id: RunId | undefined,
  shouldPoll: boolean,
): null | string =>
  shouldPoll && userId !== undefined && id !== undefined
    ? `${ref.instance.origin}:${ref.contestId}:${userId}:${id}`
    : null;

export const useRunQuery = (
  ref: ContestRef | undefined,
  id: RunId | undefined,
  options?: { readonly initialVerdict?: Verdict; readonly poll?: boolean },
): UseQueryResult<RunDetails> => {
  const app = useContestApp();
  const safeRef = ref ?? fallbackRef(app.instance.origin, app.instance.entryPath);
  const user = useSessionUser(safeRef);
  const isVisible = useIsDocumentVisible();
  const isEnabled = ref !== undefined && user !== undefined && id !== undefined;
  const shouldPoll = isEnabled && (options?.poll ?? true);
  const isOwner = useIsPollerOwner(buildPollerKey(safeRef, user?.id, id, shouldPoll));
  const safeRunId = id ?? brandRunId("");
  const canPoll = shouldPoll && isOwner && isVisible;

  const query = useQuery<RunDetails>({
    queryKey: contestQueryKeys.run(safeRef, user?.id ?? "", safeRunId),
    enabled: isEnabled,
    refetchIntervalInBackground: false,
    refetchInterval: (currentQuery) =>
      computePollDelay(
        canPoll,
        currentQuery.state.data?.verdict ?? options?.initialVerdict,
        currentQuery.state.dataUpdateCount,
      ) ?? false,
    queryFn: async ({ signal }) =>
      await app.runWithSession(safeRef, async (session, sig) => await session.run(safeRunId, sig), {
        retryOnSessionExpired: true,
        signal,
      }),
  });

  useEffect(() => {
    const details = query.data;
    if (details === undefined || ref === undefined || user === undefined) {
      return;
    }
    const summary = toRunSummary(details);
    const updateList = (
      list: readonly RunSummary[] | undefined,
    ): readonly RunSummary[] | undefined =>
      list?.map((item) => (item.id === summary.id ? summary : item));
    app.queryClient.setQueryData(contestQueryKeys.runs(ref, user.id), updateList);
    app.queryClient.setQueryData(
      contestQueryKeys.runs(ref, user.id, details.problemId),
      updateList,
    );
  }, [app.queryClient, query.data, ref, user]);

  return query;
};
