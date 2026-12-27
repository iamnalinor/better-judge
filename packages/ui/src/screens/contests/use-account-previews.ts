import { useQueries } from "@tanstack/react-query";
import { useMemo } from "react";

import {
  type ContestSession,
  type ContestStatus,
  type ContestSummary,
  type DeadlineNote,
  type DeadlinePublication,
  isProviderError,
  type ProblemId,
  providerError,
  type ProviderError,
  type RetryCatalogStatus,
  type RunSummary,
  type UserIdentity,
} from "@better-judge/contract";

import { computeBackoffDelay } from "../../app/connection-backoff.ts";
import { useActiveUser, useContestApp } from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";
import { CATALOG_FRESH_MS, type CatalogSeed, shareCatalogSeed } from "../parts/catalog-seed.ts";
import { visiblePublication } from "../parts/deadline-info.tsx";
import { usePublicationVersion } from "../parts/session-query-context.ts";
import { variantProblems } from "../parts/variant-problems.ts";

type Preview = {
  readonly status: ContestStatus;
  readonly runs: readonly RunSummary[] | undefined;
  readonly deadlines: readonly DeadlineNote[];
  readonly publication?: DeadlinePublication | undefined;
};

type UnfilteredPreview = CatalogSeed &
  Preview & {
    readonly variant: readonly ProblemId[] | undefined;
    readonly requiresName: boolean;
  };

export type ContestPreview = {
  readonly data: Preview | undefined;
  readonly error: unknown;
  readonly isError: boolean;
  readonly isFetching: boolean;
};

const STATUS_ATTEMPT_LIMIT = 3;
const STATUS_BACKOFF = {
  initialDelayMs: 1000,
  maxDelayMs: 2000,
  jitterRatio: 0,
  random: Math.random,
};
const MAX_TIMER_MS = 2_147_483_647;

const waitForRetry = async (ms: number, signal: AbortSignal): Promise<void> => {
  signal.throwIfAborted();
  const delay = Math.min(ms, MAX_TIMER_MS);
  await new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(new DOMException("Contest load cancelled", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, delay);
    signal.addEventListener("abort", abort, { once: true });
  });
  if (ms > delay) {
    await waitForRetry(ms - delay, signal);
  }
};

const isTemporaryReadFailure = (error: unknown): error is ProviderError =>
  isProviderError(error) &&
  error.retryable &&
  (error.kind === "offline" ||
    error.kind === "timeout" ||
    error.kind === "rateLimited" ||
    (error.kind === "protocol" && error.httpStatus !== undefined));

const serverRetryDelay = ({ retryAfterMs }: ProviderError): number =>
  retryAfterMs !== undefined && Number.isSafeInteger(retryAfterMs) ? retryAfterMs : 0;

const catalogStatusRetry = (querySignal: AbortSignal, checkAccount: () => void) => {
  let attempts = 0;
  const hasRemaining = () => attempts < STATUS_ATTEMPT_LIMIT;
  const readStatus: RetryCatalogStatus = async (read, parentSignal) => {
    const signal =
      parentSignal === undefined || parentSignal === querySignal
        ? querySignal
        : AbortSignal.any([querySignal, parentSignal]);
    for (;;) {
      signal.throwIfAborted();
      checkAccount();
      if (!hasRemaining()) {
        throw providerError({ kind: "protocol", retryable: false }, undefined, {
          reason: "CATALOG_STATUS_ATTEMPT_LIMIT",
          userMessage: "Исчерпан лимит попыток чтения статуса контеста.",
        });
      }
      attempts += 1;
      try {
        return await read();
      } catch (error) {
        signal.throwIfAborted();
        if (!hasRemaining() || !isTemporaryReadFailure(error)) {
          throw error;
        }
        const backoff = computeBackoffDelay(attempts - 1, STATUS_BACKOFF);
        await waitForRetry(Math.max(backoff, serverRetryDelay(error)), signal);
      }
    }
  };
  return { hasRemaining, readStatus };
};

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
  retryStatus: RetryCatalogStatus,
  signal?: AbortSignal,
): Promise<Omit<UnfilteredPreview, "logoutEpoch">> => {
  const requiresName = session.variant !== undefined && !hasName(session.user);
  const summary = session.status({ signal, summary: { retry: retryStatus } });
  const loadVariant = async () => {
    const { problems } = await summary;
    return await session.variant?.load(signal, problems);
  };
  const readStartedAt = Date.now();
  const [status, runs, variant, deadlines] = await Promise.allSettled([
    summary,
    session.runs({}, signal),
    loadVariant(),
    session.deadlines?.load(signal),
  ]);
  if (status.status === "rejected") {
    throw status.reason;
  }
  const loadedDeadlines = deadlines.status === "fulfilled" ? deadlines.value : undefined;
  return {
    status: status.value,
    runs: settledRuns(runs),
    variant: variant.status === "fulfilled" ? variant.value : undefined,
    deadlines: loadedDeadlines ?? [],
    loadedDeadlines,
    readStartedAt,
    requiresName,
  };
};

const selectVariant = (
  data: UnfilteredPreview,
  publication: ContestSession["publication"],
  namedVariant?: readonly ProblemId[],
): Preview => {
  const deadlines = publication?.selectDeadlines(data.deadlines) ?? data.deadlines;
  const problems = variantProblems(data.status.problems, namedVariant ?? data.variant);
  const visible = new Set(problems.map(({ id }) => id));
  return {
    status: { ...data.status, problems },
    runs: data.runs?.filter((run) => visible.has(run.problemId)),
    publication: visiblePublication(publication, deadlines),
    deadlines: deadlines.filter(
      (note) => note.problemId === undefined || visible.has(note.problemId),
    ),
  };
};

const loadAccountPreview = async (
  app: ReturnType<typeof useContestApp>,
  { ref, user }: { ref: ContestSummary["ref"]; user: UserIdentity },
  signal: AbortSignal,
): Promise<UnfilteredPreview> => {
  const checkAccount = () => {
    if (app.account?.getUser() !== user) {
      throw new DOMException("Contest load cancelled", "AbortError");
    }
  };
  signal.throwIfAborted();
  checkAccount();
  const logoutEpoch = app.getLogoutEpoch(ref);
  const retry = catalogStatusRetry(signal, checkAccount);
  await app.account?.enter(ref, { retryCatalogStatus: retry.readStatus });
  signal.throwIfAborted();
  checkAccount();
  return await app.runWithSession(
    ref,
    async (session, sig) => ({
      ...(await loadPreview(session, retry.readStatus, sig)),
      logoutEpoch,
    }),
    {
      signal,
      retryCatalogStatus: retry.readStatus,
      // Asked when the session expires: the attempts spent meanwhile count.
      retryOnSessionExpired: () => retry.hasRemaining(),
    },
  );
};

export const useAccountPreviews = (
  contests: readonly ContestSummary[],
  user: undefined | UserIdentity,
): ReadonlyMap<string, ContestPreview> => {
  const app = useContestApp();
  const name = useActiveUser();
  const queries = usePreviewQueries(contests, user);
  const publications = contests.map(({ ref }) => app.getSession(ref, user?.id)?.publication);
  const publication = publications.find((item) => item !== undefined);
  const revision = usePublicationVersion(publication);
  // Earlier rows can finish before another contest supplies the same account's name.
  // Reuse the status, runs and native deadlines across publication updates.
  const refinements = useQueries({
    queries: contests.map(({ ref }, index) => {
      const data = queries[index]?.data;
      return {
        queryKey: [
          ...contestQueryKeys.contestScope(ref),
          user?.id ?? "",
          "catalogVariant",
          name?.displayName ?? "",
          revision,
        ],
        enabled:
          user !== undefined &&
          hasName(name) &&
          data !== undefined &&
          (data.requiresName || revision !== undefined),
        staleTime: CATALOG_FRESH_MS,
        queryFn: async ({ signal }: { signal: AbortSignal }) => {
          const variant = await app.runWithSession(
            ref,
            async (session, sig) => await session.variant?.load(sig, data?.status.problems),
            { signal, source: publication === undefined ? "judge" : "publication" },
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
          : selectVariant(query.data, publications[index], variant?.data ?? undefined);
      return [
        [
          ref.contestId,
          {
            data,
            error: query.error,
            isError: query.isError,
            isFetching: [query, variant].some((result) => result?.isFetching === true),
          },
        ],
      ];
    }),
  );
};

const usePreviewQueries = (contests: readonly ContestSummary[], user: undefined | UserIdentity) => {
  const app = useContestApp();
  const schedule = useMemo(() => previewQueue(), []);
  return useQueries({
    queries:
      user === undefined
        ? []
        : contests.map(({ ref }) => ({
            queryKey: contestQueryKeys.catalogPreview(ref, user.id),
            retry: false,
            staleTime: CATALOG_FRESH_MS,
            queryFn: async ({ signal }: { signal: AbortSignal }): Promise<UnfilteredPreview> => {
              const preview = await schedule(
                async () => await loadAccountPreview(app, { ref, user }, signal),
              );
              shareCatalogSeed(app, { ref, userId: user.id }, preview);
              return preview;
            },
          })),
  });
};
