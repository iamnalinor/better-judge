import { type JSX, useState } from "react";

import type {
  ContestRef,
  RunDetails,
  RunId,
  RunTestSummary,
  TestData,
  TestDataKind,
} from "@better-judge/contract";

import { useContestApp, useSession } from "../../../app/contest-app-provider.tsx";
import { DataCells, type TestDataCellInput } from "../../../kit/display/data-cells.tsx";
import { Button } from "../../../kit/primitives/button.tsx";
import { formatInlineError } from "../error-view.ts";
import { formatMemoryBytes, formatTimeMs } from "../format.ts";

export type TestWithOptionalData = RunTestSummary & {
  readonly data?: Readonly<Partial<Record<TestDataKind, TestData>>>;
};

type LoadedTestStreams = Partial<Record<TestDataKind, string>>;
type TestStreams = TestWithOptionalData["data"];

const DATA_KINDS = ["input", "output", "answer", "checker"] as const;

type StreamState = "complete" | "metadata" | "prefix" | "unavailable" | "unknown";

type TestStream = {
  readonly state: StreamState;
  readonly text?: string;
};

const encoder = new TextEncoder();

const inspectPreview = (stream: TestData): TestStream => {
  if (stream.binary === true || stream.tooLarge === true) {
    return { state: "metadata" };
  }
  if (stream.sizeBytes === 0) {
    return { state: "complete", text: "" };
  }
  const text = stream.preview;
  if (text === undefined) {
    return { state: "metadata" };
  }
  if (stream.sizeBytes === undefined || text.includes("�")) {
    return { state: "unknown", text };
  }
  const actualBytes = encoder.encode(text).byteLength;
  if (actualBytes === stream.sizeBytes) {
    return { state: "complete", text };
  }
  return { state: actualBytes < stream.sizeBytes ? "prefix" : "unknown", text };
};

const readStream = (
  data: TestStreams,
  loaded: LoadedTestStreams,
  kind: TestDataKind,
): TestStream => {
  const full = loaded[kind];
  if (full !== undefined) {
    return { state: "complete", text: full };
  }
  const stream = data?.[kind];
  return stream === undefined ? { state: "unavailable" } : inspectPreview(stream);
};

const canLoadStream = (data: TestStreams, stream: TestStream, kind: TestDataKind): boolean => {
  const metadata = data?.[kind];
  return (
    (data === undefined || metadata !== undefined) &&
    metadata?.binary !== true &&
    metadata?.tooLarge !== true &&
    stream.state !== "complete"
  );
};

const buildDataCellInput = (
  input: TestStream,
  expected: TestStream,
  got: TestStream,
): null | TestDataCellInput => {
  const hasData = [input, expected, got].some((stream) => stream.text !== undefined);
  return hasData
    ? {
        input: input.text ?? "",
        ...(expected.text !== undefined && { expected: expected.text }),
        got: got.text ?? null,
        isComparisonIncomplete: expected.state !== "complete" || got.state !== "complete",
      }
    : null;
};

const STREAM_NOTES: Partial<Record<StreamState, string>> = {
  metadata: "доступны только сведения о файле",
  prefix: "показан фрагмент",
  unknown: "полнота текста неизвестна",
};

const StreamNote = ({
  label,
  stream,
}: {
  readonly label: string;
  readonly stream: TestStream;
}): JSX.Element | null => {
  const note = STREAM_NOTES[stream.state];
  return note === undefined ? null : (
    <p className="m-0 text-caption text-muted">
      {label}: {note}
    </p>
  );
};

const fetchTestStreams = async (
  app: ReturnType<typeof useContestApp>,
  contestRef: ContestRef,
  target: {
    readonly runId: RunId;
    readonly testNum: number;
    readonly kinds: readonly TestDataKind[];
  },
): Promise<LoadedTestStreams> => {
  const decoder = new TextDecoder();
  const next: LoadedTestStreams = {};
  for (const kind of target.kinds) {
    const bytes = await app.runWithSession(
      contestRef,
      async (active, sig) =>
        await active.runTest?.(target.runId, target.testNum, kind, undefined, sig),
      { retryOnSessionExpired: true },
    );
    if (bytes !== undefined) {
      next[kind] = decoder.decode(bytes);
    }
  }
  return next;
};

export type TestDetailBodyProps = {
  readonly contestRef: ContestRef;
  readonly runId: RunId;
  readonly test: TestWithOptionalData;
  readonly protocolDepth: RunDetails["protocolDepth"];
  readonly isPage: boolean;
};

const useTestStreamLoad = ({
  contestRef,
  isPage,
  protocolDepth,
  runId,
  test,
}: TestDetailBodyProps) => {
  const app = useContestApp();
  const session = useSession(contestRef);
  const hasStreamAccess = isPage && protocolDepth === "testData" && session?.runTest !== undefined;
  const [loaded, setLoaded] = useState<LoadedTestStreams>({});
  const [isLoading, setIsLoading] = useState(false);
  const [errorText, setErrorText] = useState<null | string>(null);
  const streams = {
    input: readStream(test.data, loaded, "input"),
    answer: readStream(test.data, loaded, "answer"),
    output: readStream(test.data, loaded, "output"),
    checker: readStream(test.data, loaded, "checker"),
  };
  const kinds = hasStreamAccess
    ? DATA_KINDS.filter((kind) => canLoadStream(test.data, streams[kind], kind))
    : [];

  const handleLoadData = async (): Promise<void> => {
    if (isLoading || kinds.length === 0) {
      return;
    }
    setIsLoading(true);
    setErrorText(null);
    try {
      const next = await fetchTestStreams(app, contestRef, { kinds, runId, testNum: test.number });
      setLoaded((previous) => ({ ...previous, ...next }));
    } catch (error) {
      setErrorText(formatInlineError(error));
    } finally {
      setIsLoading(false);
    }
  };

  return { canLoadData: kinds.length > 0, errorText, handleLoadData, isLoading, streams };
};

const CheckerMessage = ({ text }: { readonly text?: string }): JSX.Element | null =>
  text === undefined || text.length === 0 ? null : (
    <div className="flex flex-col gap-1">
      <span className="text-caption text-faint">Сообщение чекера</span>
      <p className="m-0 font-mono text-caption leading-[19px] text-ink">{text}</p>
    </div>
  );

export const TestDetailBody = (props: TestDetailBodyProps): JSX.Element => {
  const { isPage, test } = props;
  const { canLoadData, errorText, handleLoadData, isLoading, streams } = useTestStreamLoad(props);
  const cellData = buildDataCellInput(streams.input, streams.answer, streams.output);
  const checkerText = streams.checker.text ?? test.comment;

  return (
    <div
      className={`flex flex-col gap-3 border-t border-rule bg-paper ${isPage ? "px-4 py-3.5" : "p-3"}`}
    >
      <CheckerMessage {...(checkerText !== undefined && { text: checkerText })} />
      {cellData !== null && <DataCells data={cellData} size={isPage ? "md" : "sm"} />}
      <StreamNote label="Ожидается" stream={streams.answer} />
      <StreamNote label="Получено" stream={streams.output} />
      {canLoadData && (
        <Button
          className="self-start"
          loading={isLoading}
          onClick={() => {
            void handleLoadData();
          }}
          size="sm"
          variant="secondary"
        >
          {isLoading ? "Загружаем данные теста" : "Загрузить данные теста"}
        </Button>
      )}
      {errorText !== null && (
        <div className="text-caption text-bad" role="alert">
          Не удалось загрузить данные теста: {errorText}
        </div>
      )}
      {!isPage && (
        <div className="flex gap-4 text-caption text-faint">
          <span>Время: {formatTimeMs(test.timeMs)}</span>
          <span>Память: {formatMemoryBytes(test.memoryBytes)}</span>
        </div>
      )}
    </div>
  );
};
