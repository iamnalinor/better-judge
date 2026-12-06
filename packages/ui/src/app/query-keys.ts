import { QueryClient } from "@tanstack/react-query";

import {
  type ContestRef,
  type InstanceRef,
  isProviderError,
  type ProblemId,
  type RunId,
} from "@better-judge/contract";

export const BJ_QUERY_PREFIX = "bj" as const;

export const NO_RETRY_MUTATION_OPTIONS: { readonly retry: false } = { retry: false } as const;

export type RunsQueryKey =
  | readonly [typeof BJ_QUERY_PREFIX, "contest", string, string, string, "runs", "all"]
  | readonly [
      typeof BJ_QUERY_PREFIX,
      "contest",
      string,
      string,
      string,
      "runs",
      "problem",
      ProblemId,
    ];

export const contestQueryKeys: {
  readonly all: readonly [typeof BJ_QUERY_PREFIX];
  readonly catalog: (
    instance: InstanceRef,
  ) => readonly [typeof BJ_QUERY_PREFIX, "catalog", string, string];
  readonly contestInfo: (
    ref: ContestRef,
  ) => readonly [typeof BJ_QUERY_PREFIX, "contestInfo", string, string, string];
  readonly contestScope: (
    ref: ContestRef,
  ) => readonly [typeof BJ_QUERY_PREFIX, "contest", string, string];
  readonly status: (
    ref: ContestRef,
    userId: string,
  ) => readonly [typeof BJ_QUERY_PREFIX, "contest", string, string, string, "status"];
  readonly problem: (
    ref: ContestRef,
    userId: string,
    problemId: ProblemId,
  ) => readonly [typeof BJ_QUERY_PREFIX, "contest", string, string, string, "problem", ProblemId];
  readonly statement: (
    ref: ContestRef,
    userId: string,
    problemId: ProblemId,
  ) => readonly [typeof BJ_QUERY_PREFIX, "contest", string, string, string, "statement", ProblemId];
  readonly runs: (ref: ContestRef, userId: string, problemId?: ProblemId) => RunsQueryKey;
  readonly run: (
    ref: ContestRef,
    userId: string,
    runId: RunId,
  ) => readonly [typeof BJ_QUERY_PREFIX, "contest", string, string, string, "run", RunId];
  readonly standings: (
    ref: ContestRef,
    userId: string,
  ) => readonly [typeof BJ_QUERY_PREFIX, "contest", string, string, string, "standings"];
  readonly deadlines: (
    ref: ContestRef,
    userId: string,
  ) => readonly [typeof BJ_QUERY_PREFIX, "contest", string, string, string, "deadlines"];
  readonly variant: (
    ref: ContestRef,
    userId: string,
  ) => readonly [typeof BJ_QUERY_PREFIX, "contest", string, string, string, "variant"];
  readonly clars: (
    ref: ContestRef,
    userId: string,
  ) => readonly [typeof BJ_QUERY_PREFIX, "contest", string, string, string, "clars"];
} = {
  all: [BJ_QUERY_PREFIX],
  catalog: (instance: InstanceRef): readonly [typeof BJ_QUERY_PREFIX, "catalog", string, string] =>
    [BJ_QUERY_PREFIX, "catalog", instance.origin, instance.entryPath] as const,
  contestInfo: (
    ref: ContestRef,
  ): readonly [typeof BJ_QUERY_PREFIX, "contestInfo", string, string, string] =>
    [
      BJ_QUERY_PREFIX,
      "contestInfo",
      ref.instance.origin,
      ref.instance.entryPath,
      ref.contestId,
    ] as const,
  contestScope: (ref: ContestRef): readonly [typeof BJ_QUERY_PREFIX, "contest", string, string] =>
    [BJ_QUERY_PREFIX, "contest", ref.instance.origin, ref.contestId] as const,
  status: (
    ref: ContestRef,
    userId: string,
  ): readonly [typeof BJ_QUERY_PREFIX, "contest", string, string, string, "status"] =>
    [BJ_QUERY_PREFIX, "contest", ref.instance.origin, ref.contestId, userId, "status"] as const,
  problem: (
    ref: ContestRef,
    userId: string,
    problemId: ProblemId,
  ): readonly [typeof BJ_QUERY_PREFIX, "contest", string, string, string, "problem", ProblemId] =>
    [
      BJ_QUERY_PREFIX,
      "contest",
      ref.instance.origin,
      ref.contestId,
      userId,
      "problem",
      problemId,
    ] as const,
  statement: (
    ref: ContestRef,
    userId: string,
    problemId: ProblemId,
  ): readonly [typeof BJ_QUERY_PREFIX, "contest", string, string, string, "statement", ProblemId] =>
    [
      BJ_QUERY_PREFIX,
      "contest",
      ref.instance.origin,
      ref.contestId,
      userId,
      "statement",
      problemId,
    ] as const,
  runs: (ref: ContestRef, userId: string, problemId?: ProblemId): RunsQueryKey =>
    problemId === undefined
      ? ([
          BJ_QUERY_PREFIX,
          "contest",
          ref.instance.origin,
          ref.contestId,
          userId,
          "runs",
          "all",
        ] as const)
      : ([
          BJ_QUERY_PREFIX,
          "contest",
          ref.instance.origin,
          ref.contestId,
          userId,
          "runs",
          "problem",
          problemId,
        ] as const),
  run: (
    ref: ContestRef,
    userId: string,
    runId: RunId,
  ): readonly [typeof BJ_QUERY_PREFIX, "contest", string, string, string, "run", RunId] =>
    [BJ_QUERY_PREFIX, "contest", ref.instance.origin, ref.contestId, userId, "run", runId] as const,
  standings: (
    ref: ContestRef,
    userId: string,
  ): readonly [typeof BJ_QUERY_PREFIX, "contest", string, string, string, "standings"] =>
    [BJ_QUERY_PREFIX, "contest", ref.instance.origin, ref.contestId, userId, "standings"] as const,
  deadlines: (
    ref: ContestRef,
    userId: string,
  ): readonly [typeof BJ_QUERY_PREFIX, "contest", string, string, string, "deadlines"] =>
    [BJ_QUERY_PREFIX, "contest", ref.instance.origin, ref.contestId, userId, "deadlines"] as const,
  variant: (
    ref: ContestRef,
    userId: string,
  ): readonly [typeof BJ_QUERY_PREFIX, "contest", string, string, string, "variant"] =>
    [BJ_QUERY_PREFIX, "contest", ref.instance.origin, ref.contestId, userId, "variant"] as const,
  clars: (
    ref: ContestRef,
    userId: string,
  ): readonly [typeof BJ_QUERY_PREFIX, "contest", string, string, string, "clars"] =>
    [BJ_QUERY_PREFIX, "contest", ref.instance.origin, ref.contestId, userId, "clars"] as const,
};

const shouldRetryQuery = (failureCount: number, error: unknown): boolean =>
  failureCount < 1 && isProviderError(error) && error.retryable;

/** Default QueryClient used when the host does not supply one. Mutations never retry automatically. */
export const createDefaultQueryClient = (): QueryClient =>
  new QueryClient({
    defaultOptions: {
      queries: {
        retry: shouldRetryQuery,
        refetchOnWindowFocus: false,
      },
      mutations: {
        retry: false,
      },
    },
  });
