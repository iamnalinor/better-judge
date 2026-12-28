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

type ContestScope = readonly [typeof BJ_QUERY_PREFIX, "contest", string, string, string];
type ContestUserScope = readonly [...ContestScope, string];

export type RunsQueryKey =
  | readonly [...ContestUserScope, "runs", "all"]
  | readonly [...ContestUserScope, "runs", "problem", ProblemId];

const contestScope = (ref: ContestRef): ContestScope => [
  BJ_QUERY_PREFIX,
  "contest",
  ref.instance.origin,
  ref.instance.entryPath,
  ref.contestId,
];

const userScope = (ref: ContestRef, userId: string): ContestUserScope => [
  ...contestScope(ref),
  userId,
];

export const contestQueryKeys: {
  readonly all: readonly [typeof BJ_QUERY_PREFIX];
  readonly catalog: (
    instance: InstanceRef,
  ) => readonly [typeof BJ_QUERY_PREFIX, "catalog", string, string];
  readonly contestInfo: (
    ref: ContestRef,
  ) => readonly [typeof BJ_QUERY_PREFIX, "contestInfo", string, string, string];
  readonly contestScope: (ref: ContestRef) => ContestScope;
  readonly catalogPreview: (
    ref: ContestRef,
    userId: string,
  ) => readonly [...ContestUserScope, "catalogPreview"];
  readonly status: (ref: ContestRef, userId: string) => readonly [...ContestUserScope, "status"];
  readonly problem: (
    ref: ContestRef,
    userId: string,
    problemId: ProblemId,
  ) => readonly [...ContestUserScope, "problem", ProblemId];
  readonly statement: (
    ref: ContestRef,
    userId: string,
    problemId: ProblemId,
  ) => readonly [...ContestUserScope, "statement", ProblemId];
  readonly runs: (ref: ContestRef, userId: string, problemId?: ProblemId) => RunsQueryKey;
  readonly run: (
    ref: ContestRef,
    userId: string,
    runId: RunId,
  ) => readonly [...ContestUserScope, "run", RunId];
  readonly standingsAvailability: (
    ref: ContestRef,
    userId: string,
  ) => readonly [...ContestUserScope, "standingsAvailability"];
  readonly standings: (
    ref: ContestRef,
    userId: string,
    sessionVersion?: number,
  ) => readonly [...ContestUserScope, "standings", ...([] | [number])];
  readonly deadlines: (
    ref: ContestRef,
    userId: string,
  ) => readonly [...ContestUserScope, "deadlines"];
  readonly variant: (ref: ContestRef, userId: string) => readonly [...ContestUserScope, "variant"];
  readonly clars: (ref: ContestRef, userId: string) => readonly [...ContestUserScope, "clars"];
} = {
  all: [BJ_QUERY_PREFIX] as const,
  catalog: (instance: InstanceRef) =>
    [BJ_QUERY_PREFIX, "catalog", instance.origin, instance.entryPath] as const,
  contestInfo: (ref: ContestRef) =>
    [
      BJ_QUERY_PREFIX,
      "contestInfo",
      ref.instance.origin,
      ref.instance.entryPath,
      ref.contestId,
    ] as const,
  contestScope,
  catalogPreview: (ref: ContestRef, userId: string) => [
    ...userScope(ref, userId),
    "catalogPreview",
  ],
  status: (ref: ContestRef, userId: string) => [...userScope(ref, userId), "status"] as const,
  problem: (ref: ContestRef, userId: string, problemId: ProblemId) =>
    [...userScope(ref, userId), "problem", problemId] as const,
  statement: (ref: ContestRef, userId: string, problemId: ProblemId) =>
    [...userScope(ref, userId), "statement", problemId] as const,
  runs: (ref: ContestRef, userId: string, problemId?: ProblemId): RunsQueryKey =>
    problemId === undefined
      ? [...userScope(ref, userId), "runs", "all"]
      : [...userScope(ref, userId), "runs", "problem", problemId],
  run: (ref: ContestRef, userId: string, runId: RunId) =>
    [...userScope(ref, userId), "run", runId] as const,
  standingsAvailability: (ref: ContestRef, userId: string) => [
    ...userScope(ref, userId),
    "standingsAvailability",
  ],
  standings: (ref: ContestRef, userId: string, sessionVersion?: number) =>
    sessionVersion === undefined
      ? [...userScope(ref, userId), "standings"]
      : [...userScope(ref, userId), "standings", sessionVersion],
  deadlines: (ref: ContestRef, userId: string) => [...userScope(ref, userId), "deadlines"] as const,
  variant: (ref: ContestRef, userId: string) => [...userScope(ref, userId), "variant"] as const,
  clars: (ref: ContestRef, userId: string) => [...userScope(ref, userId), "clars"] as const,
} as const;

const shouldRetryQuery = (failureCount: number, error: unknown): boolean =>
  failureCount < 1 &&
  isProviderError(error) &&
  error.retryable &&
  error.kind !== "rateLimited" &&
  error.retryAt === undefined &&
  error.retryAfterMs === undefined;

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
