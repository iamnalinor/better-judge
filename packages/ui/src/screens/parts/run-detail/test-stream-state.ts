import type { RunTestSummary, TestData, TestDataKind } from "@better-judge/contract";

const REPLACEMENT_CHARACTER = "\u{FFFD}";

export type TestWithOptionalData = RunTestSummary & {
  readonly data?: Readonly<Partial<Record<TestDataKind, TestData>>>;
};

export type LoadedTestStreams = Partial<Record<TestDataKind, string>>;
export type TestStreams = TestWithOptionalData["data"];

export const DATA_KINDS = ["input", "output", "answer", "checker"] as const;

export type StreamState =
  "binary" | "complete" | "metadata" | "prefix" | "tooLarge" | "unavailable" | "unknown";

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

export type StreamFetchResult = {
  readonly loaded: LoadedTestStreams;
  readonly denied: readonly TestDataKind[];
  readonly failure: null | { readonly error: unknown };
};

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
  if (stream.sizeBytes === undefined || text.includes(REPLACEMENT_CHARACTER)) {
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
  options: { readonly kind: TestDataKind; readonly shouldUseLoaded: boolean },
): TestStream => {
  if (current.denied.includes(options.kind)) {
    return { state: "unavailable" };
  }
  if (options.shouldUseLoaded) {
    const full = current.loaded[options.kind];
    if (full !== undefined) {
      return { state: "complete", text: full };
    }
  }
  const stream = data?.[options.kind];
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

export const resolveStreamsForTest = (
  data: TestStreams,
  current: StreamFetchResult,
  shouldUseLoaded: boolean,
): ResolvedTestStreams => ({
  input: readStream(data, current, { kind: "input", shouldUseLoaded }),
  answer: readStream(data, current, { kind: "answer", shouldUseLoaded }),
  output: readStream(data, current, { kind: "output", shouldUseLoaded }),
  checker: readStream(data, current, { kind: "checker", shouldUseLoaded }),
});
