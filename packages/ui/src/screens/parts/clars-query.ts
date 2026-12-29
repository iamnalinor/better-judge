import { useQuery, type UseQueryResult } from "@tanstack/react-query";

import { type ClarificationList, type ContestRef, isProviderError } from "@better-judge/contract";

import { useCapabilities, useContestApp, useSessionUser } from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";
import { type Messages, ru } from "../../i18n/messages.ts";
import { readAfterLimit } from "./clars-limit.ts";
import { useIsClarsPoller } from "./use-clars-poller.ts";

type FetchedList = ClarificationList & { readonly startedAt: number };

const POLL_MS = 60_000;
/** The participant waits for an answer. */
const WAITING_POLL_MS = 20_000;

/** The end of the contest leaves old questions unanswered, so only a running one is worth hurrying for. */
export const clarsPollDelay = (list: ClarificationList | undefined): number =>
  list?.canAsk === true &&
  list.messages.some(({ isAnswered, kind }) => kind === "question" && !isAnswered)
    ? WAITING_POLL_MS
    : POLL_MS;

type ListState = {
  readonly data: ClarificationList | undefined;
  readonly error: unknown;
  readonly errorUpdatedAt: number;
};

const nextAttemptAt = ({ data, error, errorUpdatedAt }: ListState): number => {
  if (!isProviderError(error)) {
    return 0;
  }
  if (!error.retryable) {
    return Infinity;
  }
  const minimum = error.kind === "rateLimited" ? POLL_MS : clarsPollDelay(data);
  const retryAt = error.retryAt ?? errorUpdatedAt + (error.retryAfterMs ?? 0);
  return Math.max(errorUpdatedAt + minimum, retryAt);
};

/** One predicate for polling, focus, reconnect and cross-tab notices; manual retry bypasses it. */
export const canAutoRefreshClars = (state: ListState): boolean =>
  Date.now() >= nextAttemptAt(state);

const canRefresh = ({ state }: { readonly state: ListState }): boolean =>
  canAutoRefreshClars(state);

const pollInterval = ({ state }: { readonly state: ListState }) => {
  const at = nextAttemptAt(state);
  return Number.isFinite(at)
    ? Math.min(2_147_483_647, Math.max(clarsPollDelay(state.data), at - Date.now()))
    : false;
};

const useClarsContext = (ref: ContestRef | undefined) => {
  const app = useContestApp();
  const safeRef = ref ?? { instance: app.instance, contestId: "" };
  const user = useSessionUser(safeRef);
  const isAvailable = useCapabilities(safeRef)?.clars === true;
  const queryKey = contestQueryKeys.clars(safeRef, user?.id ?? "");
  return {
    app,
    safeRef,
    queryKey,
    enabled: ref !== undefined && user !== undefined && isAvailable,
  };
};

/** Messages of the jury and own questions. Only one view may poll: every observer has its own timer. */
export const useClarsQuery = (
  ref: ContestRef | undefined,
  { poll = false }: { readonly poll?: boolean } = {},
): UseQueryResult<FetchedList> => {
  const { app, safeRef, queryKey, enabled } = useClarsContext(ref);
  const isOwner = useIsClarsPoller(
    poll && enabled ? JSON.stringify(queryKey) : null,
    canAutoRefreshClars,
  );
  return useQuery<FetchedList>({
    queryKey,
    enabled,
    staleTime: (query) => clarsPollDelay(query.state.data),
    retryOnMount: false,
    refetchOnMount: canRefresh,
    refetchOnReconnect: canRefresh,
    // A hidden tab does not poll, so it catches up when the participant returns.
    refetchOnWindowFocus: poll && canRefresh,
    refetchIntervalInBackground: false,
    refetchInterval: isOwner ? pollInterval : false,
    queryFn: async ({ signal }) =>
      await readAfterLimit({ client: app.queryClient, key: queryKey }, signal, async () => {
        // A late response or a local read-mark update must never turn an old list into proof of absence.
        const startedAt = Date.now();
        const list = await app.runWithSession(
          safeRef,
          async (session, sig) =>
            session.clars === undefined
              ? { canAsk: false, messages: [] }
              : await session.clars.list(sig),
          { retryOnSessionExpired: true, signal },
        );
        return { ...list, startedAt };
      }),
  });
};

/** Without own questions and the right to ask, only the jury writes there. */
export const questionsLabel = (
  { canAsk, messages }: ClarificationList,
  m: Messages = ru,
): string =>
  canAsk || messages.some(({ kind }) => kind === "question") ? m.questions : m.announcements;

/** The last known list while the contest has the feature. */
export const useClars = (ref: ContestRef | undefined): ClarificationList | undefined => {
  const isAvailable = useCapabilities(ref)?.clars === true;
  const { data } = useClarsQuery(ref);
  return isAvailable ? data : undefined;
};
