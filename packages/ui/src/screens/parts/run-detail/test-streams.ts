import { useEffect, useMemo, useRef, useState } from "react";

import {
  type ContestRef,
  isProviderError,
  type RunDetails,
  type RunId,
  type RunTestSummary,
  type TestData,
  type TestDataKind,
} from "@better-judge/contract";

import { useContestApp, useSession } from "../../../app/contest-app-provider.tsx";
import { formatInlineError } from "../error-view.ts";

export type TestWithOptionalData = RunTestSummary & {
  readonly data?: Readonly<Partial<Record<TestDataKind, TestData>>>;
};

export type LoadedTestStreams = Partial<Record<TestDataKind, string>>;
export type TestStreams = TestWithOptionalData["data"];

export const DATA_KINDS = ["input", "output", "answer", "checker"] as const;

export type StreamState =
  | "binary"
  | "complete"
  | "metadata"
  | "prefix"
  | "tooLarge"
  | "unavailable"
  | "unknown";

export type TestStream = {
  readonly state: StreamState;
  readonly text?: string;
  readonly previewBytes?: number;
};

export type ResolvedTestStreams = {
  readonly input: TestStream;
  readonly answer: TestStream;
  readonly output: TestStream;
  readonly checker: TestStream;
};

type StreamFetchResult = {
  readonly loaded: LoadedTestStreams;
  readonly denied: readonly TestDataKind[];
  readonly errorText: null | string;
};

export type TestStreamViewModel = {
  readonly canLoadData: boolean;
  readonly errorText: null | string;
  readonly hasStreamAccess: boolean;
  readonly isLoading: boolean;
  readonly loadData: () => void;
  readonly streams: ResolvedTestStreams;
};

const EMPTY_FETCH: StreamFetchResult = { loaded: {}, denied: [], errorText: null };
const encoder = new TextEncoder();

export const inspectPreview = (stream: TestData): TestStream => {
  if (stream.binary === true) {
    return { state: "binary" };
  }
  if (stream.tooLarge === true) {
    return { state: "tooLarge" };
  }
  if (stream.sizeBytes === 0) {
    return { state: "complete", text: "" };
  }
  const text = stream.preview;
  if (text === undefined) {
    return { state: "metadata" };
  }
  if (stream.sizeBytes === undefined || text.includes("\u{FFFD}")) {
    return { state: "unknown", text };
  }
  const actualBytes = encoder.encode(text).byteLength;
  if (actualBytes === stream.sizeBytes) {
    return { state: "complete", text };
  }
  return actualBytes < stream.sizeBytes
    ? { state: "prefix", text, previewBytes: actualBytes }
    : { state: "unknown", text };
};

const readStream = (
  data: TestStreams,
  current: StreamFetchResult,
  kind: TestDataKind,
): TestStream => {
  if (current.denied.includes(kind)) {
    return { state: "unavailable" };
  }
  const full = current.loaded[kind];
  if (full !== undefined) {
    return { state: "complete", text: full };
  }
  const stream = data?.[kind];
  return stream === undefined ? { state: "unavailable" } : inspectPreview(stream);
};

export const canLoadStream = (
  data: TestStreams,
  stream: TestStream,
  kind: TestDataKind,
): boolean => {
  const metadata = data?.[kind];
  return (
    metadata !== undefined &&
    stream.state !== "complete" &&
    stream.state !== "unavailable" &&
    stream.state !== "binary" &&
    stream.state !== "tooLarge"
  );
};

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
  let errorText: null | string = null;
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
      errorText ??= formatInlineError(error);
    }
  }
  return { loaded, denied, errorText };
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
  return { loaded, denied, errorText: next.errorText };
};

const resolveStreamsForTest = (
  data: TestStreams,
  current: StreamFetchResult,
): ResolvedTestStreams => ({
  input: readStream(data, current, "input"),
  answer: readStream(data, current, "answer"),
  output: readStream(data, current, "output"),
  checker: readStream(data, current, "checker"),
});

export type UseRunTestStreamsParams = {
  readonly contestRef: ContestRef;
  readonly isPage: boolean;
  readonly protocolDepth: RunDetails["protocolDepth"];
  readonly runId: RunId;
};

type CachedTestEntry = { readonly dataRef: TestStreams; readonly result: StreamFetchResult };
type ScopedCache<TScope> = {
  readonly scope: TScope;
  readonly tests: Readonly<Record<number, CachedTestEntry>>;
};

const mergeCachedEntry = <TScope>(
  prev: ScopedCache<TScope> | undefined,
  scope: TScope,
  update: { readonly test: TestWithOptionalData; readonly next: StreamFetchResult },
): ScopedCache<TScope> => {
  const base = prev?.scope === scope ? prev.tests : {};
  const prevEntry = base[update.test.number];
  const prevResult =
    prevEntry !== undefined && prevEntry.dataRef === update.test.data
      ? prevEntry.result
      : EMPTY_FETCH;
  return {
    scope,
    tests: {
      ...base,
      [update.test.number]: {
        dataRef: update.test.data,
        result: mergeFetchResult(prevResult, update.next),
      },
    },
  };
};

/** Manages per-test stream expansion and caching within a single run protocol without leaking across tests or revoked sessions. */
export const useRunTestStreams = ({
  contestRef,
  isPage,
  protocolDepth,
  runId,
}: UseRunTestStreamsParams): ((test: TestWithOptionalData) => TestStreamViewModel) => {
  const app = useContestApp();
  const session = useSession(contestRef);
  const hasStreamAccess = isPage && protocolDepth === "testData" && session?.runTest !== undefined;
  const scope = useMemo(
    () => [contestRef, session, runId, hasStreamAccess] as const,
    [contestRef, session, runId, hasStreamAccess],
  );
  const [cache, setCache] = useState<ScopedCache<typeof scope>>();
  const [pending, setPending] = useState<{
    readonly scope: typeof scope;
    readonly testNum: number;
  }>();
  const activeRequestRef = useRef<null | {
    readonly scope: typeof scope;
    readonly controller: AbortController;
  }>(null);

  useEffect(
    () => () => {
      if (activeRequestRef.current?.scope !== scope) {
        return;
      }
      activeRequestRef.current.controller.abort();
      activeRequestRef.current = null;
    },
    [scope],
  );

  const activeTests = cache?.scope === scope ? cache.tests : {};

  const requestTest = async (
    test: TestWithOptionalData,
    kinds: readonly TestDataKind[],
  ): Promise<void> => {
    activeRequestRef.current?.controller.abort();
    const controller = new AbortController();
    activeRequestRef.current = { scope, controller };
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
    setCache((prev) => mergeCachedEntry(prev, scope, { test, next }));
    activeRequestRef.current = null;
    setPending((prev) =>
      prev?.scope === scope && prev.testNum === test.number ? undefined : prev,
    );
  };

  return (test: TestWithOptionalData): TestStreamViewModel => {
    const entry = activeTests[test.number];
    const current = entry !== undefined && entry.dataRef === test.data ? entry.result : EMPTY_FETCH;
    const streams = resolveStreamsForTest(test.data, current);
    const kinds = hasStreamAccess
      ? DATA_KINDS.filter((kind) => canLoadStream(test.data, streams[kind], kind))
      : [];
    const isLoading = pending?.scope === scope && pending.testNum === test.number;
    return {
      canLoadData: kinds.length > 0,
      errorText: current.errorText,
      hasStreamAccess,
      isLoading,
      loadData: () => {
        if (!isLoading && kinds.length > 0) {
          void requestTest(test, kinds);
        }
      },
      streams,
    };
  };
};
