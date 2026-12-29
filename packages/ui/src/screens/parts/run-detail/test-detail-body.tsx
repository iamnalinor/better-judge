import type { JSX } from "react";

import type {
  ResolvedTestStreams,
  StreamState,
  TestStream,
  TestStreamViewModel,
  TestWithOptionalData,
} from "./test-streams.ts";

import { type Messages, useMessages } from "../../../i18n/messages.ts";
import { DataCells, type TestDataCellInput } from "../../../kit/display/data-cells.tsx";
import { Check, Spinner } from "../../../kit/primitives/icons.tsx";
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

const findTruncatedBytes = (streams: ResolvedTestStreams): number | undefined => {
  const truncated = [streams.output, streams.answer, streams.input, streams.checker].filter(
    (stream) => stream.state === "prefix" && stream.previewBytes !== undefined,
  );
  return truncated.length === 0
    ? undefined
    : Math.max(...truncated.map((stream) => stream.previewBytes ?? 0));
};

const streamNotes = (m: Messages): Partial<Record<StreamState, string>> => ({
  binary: m.binary,
  metadata: m.metadataOnly,
  tooLarge: m.tooLarge,
  unknown: m.incompleteText,
});

const StreamNoteList = ({
  streams,
}: {
  readonly streams: ResolvedTestStreams;
}): JSX.Element | null => {
  const m = useMessages();
  const items = [
    { label: m.input, stream: streams.input },
    { label: m.expected, stream: streams.answer },
    { label: m.actual, stream: streams.output },
    { label: m.checker, stream: streams.checker },
  ].filter((item) => streamNotes(m)[item.stream.state] !== undefined);

  if (items.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-1">
      {items.map((item) => (
        <p className="m-0 text-caption text-muted" key={item.label}>
          {item.label}: {streamNotes(m)[item.stream.state]}
        </p>
      ))}
    </div>
  );
};

const CheckerMessage = ({ text }: { readonly text?: string }): JSX.Element | null => {
  const m = useMessages();
  return text === undefined || text.length === 0 ? null : (
    <div className="flex flex-col gap-1">
      <span className="text-caption text-faint">{m.checkerMessage}</span>
      <p className="m-0 font-mono text-caption leading-[19px] text-ink">{text}</p>
    </div>
  );
};

const FullOutputToggle = ({
  isLoading,
  isShowingFull,
  onShowFull,
  onShowPreview,
}: {
  readonly isLoading: boolean;
  readonly isShowingFull: boolean;
  readonly onShowFull: () => void;
  readonly onShowPreview: () => void;
}): JSX.Element => {
  const m = useMessages();
  return (
    <label className="bj-press inline-flex cursor-pointer items-center gap-2 self-start text-caption text-muted select-none hover:text-ink">
      <input
        checked={isShowingFull}
        className="peer sr-only"
        disabled={isLoading}
        onChange={(event) => {
          if (event.target.checked) {
            onShowFull();
          } else {
            onShowPreview();
          }
        }}
        type="checkbox"
      />
      <span
        aria-hidden="true"
        className={`flex size-4 flex-none items-center justify-center rounded-sm border transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-def ${isShowingFull ? "border-ink bg-ink text-paper" : "border-rule2 bg-card text-transparent"}`}
      >
        <Check className="block" size={12} />
      </span>
      <span>{m.fullOutput}</span>
      {isLoading && <Spinner size={12} />}
    </label>
  );
};

const TruncationNote = ({ bytes }: { readonly bytes: number | undefined }): JSX.Element | null => {
  const m = useMessages();
  return bytes === undefined ? null : (
    <p className="m-0 text-caption text-muted">
      {m.truncated} {formatMemoryBytes(bytes, m)}
    </p>
  );
};

const StreamErrorAlert = ({
  errorText,
}: {
  readonly errorText: null | string;
}): JSX.Element | null => {
  const m = useMessages();
  return errorText === null ? null : (
    <div className="text-caption text-bad" role="alert">
      {m.testFailed} {errorText}
    </div>
  );
};

const CompactTestMetrics = ({
  test,
}: {
  readonly test: TestWithOptionalData;
}): JSX.Element | null => {
  const m = useMessages();
  return test.timeMs === undefined && test.memoryBytes === undefined ? null : (
    <div className="flex gap-4 text-caption text-faint">
      {test.timeMs !== undefined && (
        <span>
          {m.timeLabel} {formatTimeMs(test.timeMs, m)}
        </span>
      )}
      {test.memoryBytes !== undefined && (
        <span>
          {m.memoryLabel} {formatMemoryBytes(test.memoryBytes, m)}
        </span>
      )}
    </div>
  );
};

export type TestDetailBodyProps = {
  readonly test: TestWithOptionalData;
  readonly isPage: boolean;
  readonly streamModel: TestStreamViewModel;
};

export const TestDetailBody = ({ isPage, streamModel, test }: TestDetailBodyProps): JSX.Element => {
  const { canToggleFull, errorText, isLoading, isShowingFull, showFull, showPreview, streams } =
    streamModel;
  const cellData = buildDataCellInput(streams.input, streams.answer, streams.output);
  const checkerText = streams.checker.text ?? test.comment;

  return (
    <div
      className={`flex flex-col gap-3 border-t border-rule bg-paper ${isPage ? "px-4 py-3.5" : "p-3"}`}
    >
      <CheckerMessage {...(checkerText !== undefined && { text: checkerText })} />
      {cellData !== null && <DataCells data={cellData} size={isPage ? "md" : "sm"} />}
      {isPage && canToggleFull ? (
        <FullOutputToggle
          isLoading={isLoading}
          isShowingFull={isShowingFull}
          onShowFull={showFull}
          onShowPreview={showPreview}
        />
      ) : (
        <TruncationNote bytes={findTruncatedBytes(streams)} />
      )}
      <StreamNoteList streams={streams} />
      <StreamErrorAlert errorText={errorText} />
      {!isPage && <CompactTestMetrics test={test} />}
    </div>
  );
};
