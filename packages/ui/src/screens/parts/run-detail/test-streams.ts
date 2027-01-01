import { useEffect, useMemo, useRef, useState } from "react";

import {
  type ContestRef,
  isProviderError,
  type RunDetails,
  type RunId,
  type TestDataKind,
} from "@better-judge/contract";

import { useContestApp, useSession } from "../../../app/contest-app-provider.tsx";
import { useMessages } from "../../../i18n/messages.ts";
import { formatInlineError } from "../error-view.ts";
import {
  canLoadStream,
  DATA_KINDS,
  type LoadedTestStreams,
  type ResolvedTestStreams,
  resolveStreamsForTest,
  type StreamFetchResult,
  type TestStreams,
  type TestWithOptionalData,
} from "./test-stream-state.ts";

export type {
  ResolvedTestStreams,
  StreamState,
  TestStream,
  TestWithOptionalData,
} from "./test-stream-state.ts";

export type TestStreamViewModel = {
  readonly canToggleFull: boolean;
  readonly errorText: null | string;
  readonly isLoading: boolean;
  readonly isShowingFull: boolean;
  readonly showFull: () => void;
  readonly showPreview: () => void;
  readonly streams: ResolvedTestStreams;
};

const EMPTY_FETCH: StreamFetchResult = { loaded: {}, denied: [], failure: null };

const isStreamUnavailable = (error: unknown): boolean =>
  isProviderError(error) && (error.kind === "forbidden" || error.kind === "notFound");

const fetchTestStreams = async (
  app: ReturnType<typeof useContestApp>,
  contestRef: ContestRef,
  target: {
    readonly runId: RunId;
    readonly testNum: number;
    readonly kinds: readonly TestDataKind[];
    readonly signal: AbortSignal;
  },
): Promise<StreamFetchResult> => {
  const decoder = new TextDecoder();
  const loaded: LoadedTestStreams = {};
  const denied: TestDataKind[] = [];
  let failure: null | { error: unknown } = null;
  for (const kind of target.kinds) {
    if (target.signal.aborted) {
      break;
    }
    try {
      const bytes = await app.runWithSession(
        contestRef,
        async (active, sig) =>
          await active.runTest?.(target.runId, target.testNum, kind, undefined, sig),
        { retryOnSessionExpired: true, signal: target.signal },
      );
      if (bytes !== undefined) {
        loaded[kind] = decoder.decode(bytes);
      }
    } catch (error) {
      if (isStreamUnavailable(error)) {
        denied.push(kind);
      }
      failure ??= { error };
    }
  }
  return { loaded, denied, failure };
};

const mergeFetchResult = (
  previous: StreamFetchResult,
  next: StreamFetchResult,
): StreamFetchResult => {
  const denied = [...new Set([...previous.denied, ...next.denied])];
  const deniedSet = new Set<string>(denied);
  const combined: LoadedTestStreams = { ...previous.loaded, ...next.loaded };
  const loaded: LoadedTestStreams = Object.fromEntries(
    Object.entries(combined).filter(([kind]) => !deniedSet.has(kind)),
  );
  return { loaded, denied, failure: next.failure };
};

type CachedTestEntry = {
  readonly dataRef: TestStreams;
  readonly isShowingFull: boolean;
  readonly result: StreamFetchResult;
};

type ScopedCache<TScope> = {
  readonly scope: TScope;
  readonly tests: Readonly<Record<number, CachedTestEntry>>;
};

const readEntry = <TScope>(
  cache: ScopedCache<TScope> | undefined,
  scope: TScope,
  test: TestWithOptionalData,
): CachedTestEntry => {
  const entry = cache?.scope === scope ? cache.tests[test.number] : undefined;
  return entry !== undefined && entry.dataRef === test.data
    ? entry
    : { dataRef: test.data, isShowingFull: false, result: EMPTY_FETCH };
};

const updateCacheEntry = <TScope>(
  prev: ScopedCache<TScope> | undefined,
  scope: TScope,
  update: {
    readonly test: TestWithOptionalData;
    readonly isShowingFull: boolean;
    readonly next?: StreamFetchResult;
  },
): ScopedCache<TScope> => {
  const base = prev?.scope === scope ? prev.tests : {};
  const existing = readEntry(prev, scope, update.test);
  const result =
    update.next === undefined ? existing.result : mergeFetchResult(existing.result, update.next);
  return {
    scope,
    tests: {
      ...base,
      [update.test.number]: {
        dataRef: update.test.data,
        isShowingFull: update.isShowingFull,
        result,
      },
    },
  };
};

const useAbortOnScopeChange = <TScope>(scope: TScope) => {
  const activeRef = useRef<null | { readonly scope: TScope; readonly controller: AbortController }>(
    null,
  );
  useEffect(
    () => () => {
      if (activeRef.current?.scope !== scope) {
        return;
      }
      activeRef.current.controller.abort();
      activeRef.current = null;
    },
    [scope],
  );
  return activeRef;
};

export type UseRunTestStreamsParams = {
  readonly contestRef: ContestRef;
  readonly isPage: boolean;
  readonly protocolDepth: RunDetails["protocolDepth"];
  readonly runId: RunId;
};

/** Manages per-test full-output toggle and caching within a single run protocol. */
export const useRunTestStreams = ({
  contestRef,
  isPage,
  protocolDepth,
  runId,
}: UseRunTestStreamsParams): ((test: TestWithOptionalData) => TestStreamViewModel) => {
  const m = useMessages();
  const app = useContestApp();
  const session = useSession(contestRef);
  const userId = session?.user.id;
  const logoutEpoch = app.getLogoutEpoch(contestRef);
  const hasStreamAccess = isPage && protocolDepth === "testData" && session?.runTest !== undefined;
  const scope = useMemo(
    () => [contestRef, userId, logoutEpoch, runId, hasStreamAccess] as const,
    [contestRef, userId, logoutEpoch, runId, hasStreamAccess],
  );
  const [cache, setCache] = useState<ScopedCache<typeof scope>>();
  const [pending, setPending] = useState<{
    readonly scope: typeof scope;
    readonly testNum: number;
  }>();
  const activeRef = useAbortOnScopeChange(scope);

  const requestTest = async (
    test: TestWithOptionalData,
    kinds: readonly TestDataKind[],
  ): Promise<void> => {
    activeRef.current?.controller.abort();
    const controller = new AbortController();
    activeRef.current = { scope, controller };
    setPending({ scope, testNum: test.number });
    const next = await fetchTestStreams(app, contestRef, {
      kinds,
      runId,
      testNum: test.number,
      signal: controller.signal,
    });
    if (controller.signal.aborted) {
      return;
    }
    setCache((prev) => updateCacheEntry(prev, scope, { test, isShowingFull: true, next }));
    activeRef.current = null;
    setPending((prev) =>
      prev?.scope === scope && prev.testNum === test.number ? undefined : prev,
    );
  };

  return (test: TestWithOptionalData): TestStreamViewModel => {
    const entry = readEntry(cache, scope, test);
    const fullStreams = resolveStreamsForTest(test.data, entry.result, true);
    const streams = entry.isShowingFull
      ? fullStreams
      : resolveStreamsForTest(test.data, entry.result, false);
    const missingKinds = hasStreamAccess
      ? DATA_KINDS.filter((kind) => canLoadStream(test.data, fullStreams[kind], kind))
      : [];
    const hasLoadedAny = Object.keys(entry.result.loaded).length > 0;
    const isLoading = pending?.scope === scope && pending.testNum === test.number;
    return {
      canToggleFull: hasStreamAccess && (missingKinds.length > 0 || hasLoadedAny),
      errorText:
        entry.result.failure === null ? null : formatInlineError(entry.result.failure.error, { m }),
      isLoading,
      isShowingFull: entry.isShowingFull && (hasLoadedAny || isLoading),
      showFull: () => {
        if (missingKinds.length === 0) {
          setCache((prev) => updateCacheEntry(prev, scope, { test, isShowingFull: true }));
        } else if (!isLoading) {
          void requestTest(test, missingKinds);
        }
      },
      showPreview: () => {
        setCache((prev) => updateCacheEntry(prev, scope, { test, isShowingFull: false }));
      },
      streams,
    };
  };
};
