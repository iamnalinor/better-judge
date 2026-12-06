import type { JSX } from "react";

import type {
  ResolvedTestStreams,
  StreamState,
  TestStream,
  TestStreamViewModel,
  TestWithOptionalData,
} from "./test-streams.ts";

import { DataCells, type TestDataCellInput } from "../../../kit/display/data-cells.tsx";
import { Button } from "../../../kit/primitives/button.tsx";
import { formatMemoryBytes, formatTimeMs } from "../format.ts";

export type { TestWithOptionalData } from "./test-streams.ts";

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

const formatTruncatedLimit = (bytes: number): string => {
  if (bytes >= 1024 * 1024) {
    const mb = bytes / (1024 * 1024);
    return `${Number.isSafeInteger(mb) ? String(mb) : mb.toFixed(1)} МБ`;
  }
  if (bytes >= 1024) {
    const kb = bytes / 1024;
    return `${Number.isSafeInteger(kb) ? String(kb) : kb.toFixed(1)} КБ`;
  }
  return `${bytes} Б`;
};

const findTruncatedBytes = (streams: ResolvedTestStreams): number | undefined => {
  const truncated = [streams.output, streams.answer, streams.input, streams.checker].filter(
    (stream) => stream.state === "prefix" && stream.previewBytes !== undefined,
  );
  return truncated.length === 0
    ? undefined
    : Math.max(...truncated.map((stream) => stream.previewBytes ?? 0));
};

const STREAM_NOTES: Partial<Record<StreamState, string>> = {
  binary: "бинарный файл",
  metadata: "доступны только сведения о файле",
  tooLarge: "файл слишком большой для просмотра",
  unknown: "полнота текста неизвестна",
};

const StreamNoteList = ({
  streams,
}: {
  readonly streams: ResolvedTestStreams;
}): JSX.Element | null => {
  const items = [
    { label: "Ввод", stream: streams.input },
    { label: "Ожидается", stream: streams.answer },
    { label: "Получено", stream: streams.output },
    { label: "Чекер", stream: streams.checker },
  ].filter((item) => STREAM_NOTES[item.stream.state] !== undefined);

  if (items.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-1">
      {items.map((item) => (
        <p className="m-0 text-caption text-muted" key={item.label}>
          {item.label}: {STREAM_NOTES[item.stream.state]}
        </p>
      ))}
    </div>
  );
};

const CheckerMessage = ({ text }: { readonly text?: string }): JSX.Element | null =>
  text === undefined || text.length === 0 ? null : (
    <div className="flex flex-col gap-1">
      <span className="text-caption text-faint">Сообщение чекера</span>
      <p className="m-0 font-mono text-caption leading-[19px] text-ink">{text}</p>
    </div>
  );

const hasLoadableIncompleteStream = (streams: ResolvedTestStreams): boolean =>
  [streams.input, streams.answer, streams.output, streams.checker].some(
    (stream) =>
      stream.state === "prefix" || stream.state === "metadata" || stream.state === "unknown",
  );

const PageLoadControl = ({
  canLoadData,
  hasStreamAccess,
  isLoading,
  onLoadData,
  streams,
}: {
  readonly canLoadData: boolean;
  readonly hasStreamAccess: boolean;
  readonly isLoading: boolean;
  readonly onLoadData: () => void;
  readonly streams: ResolvedTestStreams;
}): JSX.Element | null => {
  if (canLoadData) {
    return (
      <Button
        className="self-start"
        loading={isLoading}
        onClick={onLoadData}
        size="sm"
        variant="secondary"
      >
        {isLoading ? "Загружаем полный вывод" : "Показать полный вывод"}
      </Button>
    );
  }
  if (!hasStreamAccess && hasLoadableIncompleteStream(streams)) {
    return (
      <p className="m-0 text-caption text-muted">
        Полные данные теста недоступны для текущей сессии
      </p>
    );
  }
  return null;
};

export type TestDetailBodyProps = {
  readonly test: TestWithOptionalData;
  readonly isPage: boolean;
  readonly streamModel: TestStreamViewModel;
};

export const TestDetailBody = ({ isPage, streamModel, test }: TestDetailBodyProps): JSX.Element => {
  const { canLoadData, errorText, hasStreamAccess, isLoading, loadData, streams } = streamModel;
  const cellData = buildDataCellInput(streams.input, streams.answer, streams.output);
  const checkerText = streams.checker.text ?? test.comment;
  const truncatedBytes = findTruncatedBytes(streams);

  return (
    <div
      className={`flex flex-col gap-3 border-t border-rule bg-paper ${isPage ? "px-4 py-3.5" : "p-3"}`}
    >
      <CheckerMessage {...(checkerText !== undefined && { text: checkerText })} />
      {cellData !== null && <DataCells data={cellData} size={isPage ? "md" : "sm"} />}
      {truncatedBytes !== undefined && (
        <p className="m-0 text-caption text-muted">
          Вывод обрезан на {formatTruncatedLimit(truncatedBytes)}
        </p>
      )}
      <StreamNoteList streams={streams} />
      {isPage && (
        <PageLoadControl
          canLoadData={canLoadData}
          hasStreamAccess={hasStreamAccess}
          isLoading={isLoading}
          onLoadData={loadData}
          streams={streams}
        />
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
