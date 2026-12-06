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
import { describeUiError } from "../error-view.ts";
import { formatMemoryBytes, formatTimeMs } from "../format.ts";

export type TestWithOptionalData = RunTestSummary & {
  readonly data?: Readonly<Partial<Record<TestDataKind, TestData>>>;
};

type LoadedTestStreams = Partial<Record<TestDataKind, string>>;

const DATA_KINDS: readonly TestDataKind[] = ["input", "output", "answer", "checker"];

const readPreview = (
  data: Readonly<Partial<Record<TestDataKind, TestData>>> | undefined,
  loaded: LoadedTestStreams,
  kind: TestDataKind,
): string | undefined => loaded[kind] ?? data?.[kind]?.preview;

const buildDataCellInput = (
  test: TestWithOptionalData,
  loaded: LoadedTestStreams,
): null | TestDataCellInput => {
  const input = readPreview(test.data, loaded, "input");
  const expected = readPreview(test.data, loaded, "answer");
  const got = readPreview(test.data, loaded, "output");
  if (input === undefined && expected === undefined && got === undefined) {
    return null;
  }
  return {
    input: input ?? "",
    ...(expected !== undefined && { expected }),
    got: got ?? null,
  };
};

const fetchTestStreams = async (
  app: ReturnType<typeof useContestApp>,
  contestRef: ContestRef,
  target: { readonly runId: RunId; readonly testNum: number },
): Promise<LoadedTestStreams> => {
  const decoder = new TextDecoder();
  const next: LoadedTestStreams = {};
  for (const kind of DATA_KINDS) {
    const bytes = await app.runWithSession(
      contestRef,
      async (active, sig) =>
        active.runTest === undefined
          ? new Uint8Array()
          : await active.runTest(target.runId, target.testNum, kind, undefined, sig),
      { retryOnSessionExpired: true },
    );
    if (bytes.length > 0) {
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

export const TestDetailBody = ({
  contestRef,
  isPage,
  protocolDepth,
  runId,
  test,
}: TestDetailBodyProps): JSX.Element => {
  const app = useContestApp();
  const session = useSession(contestRef);
  const canLoadStreams = protocolDepth === "testData" && session?.runTest !== undefined;
  const [loaded, setLoaded] = useState<LoadedTestStreams>({});
  const [isLoading, setIsLoading] = useState(false);
  const [errorText, setErrorText] = useState<null | string>(null);

  const cellData = buildDataCellInput(test, loaded);
  const checkerText = readPreview(test.data, loaded, "checker") ?? test.comment;

  const handleLoadData = async (): Promise<void> => {
    if (!canLoadStreams || isLoading) {
      return;
    }
    setIsLoading(true);
    setErrorText(null);
    try {
      setLoaded(await fetchTestStreams(app, contestRef, { runId, testNum: test.number }));
    } catch (error) {
      setErrorText(describeUiError(error).summary);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      className={`flex flex-col gap-3 border-t border-rule bg-paper ${isPage ? "px-4 py-3.5" : "p-3"}`}
    >
      {checkerText !== undefined && checkerText.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-caption text-faint">Сообщение чекера</span>
          <p className="m-0 font-mono text-caption leading-[19px] text-ink">{checkerText}</p>
        </div>
      )}
      {cellData !== null && <DataCells data={cellData} size={isPage ? "md" : "sm"} />}
      {canLoadStreams && cellData === null && (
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
