import type { JSX } from "react";

import type { SampleTest } from "@better-judge/contract";

import { type Messages, useMessages } from "../i18n/messages.ts";
import { Button } from "../kit/primitives/button.tsx";
import { Play } from "../kit/primitives/icons.tsx";
import { formatTestLabel } from "./local-run-model.ts";

export type LocalRunMode = "custom" | "samples";

export type LocalRunToolbarProps = {
  readonly canRun: boolean;
  readonly hasSamples: boolean;
  readonly effectiveMode: LocalRunMode;
  readonly running: boolean;
  readonly onModeChange: (mode: LocalRunMode) => void;
  readonly onRun: () => void;
};

export const LocalRunToolbar = ({
  canRun,
  effectiveMode,
  hasSamples,
  onModeChange,
  onRun,
  running,
}: LocalRunToolbarProps): JSX.Element => {
  const m = useMessages();
  return (
    <div className="flex flex-none flex-wrap items-center justify-between gap-2 border-b border-rule px-4 py-2.5">
      <div className="flex items-center gap-1.5">
        {hasSamples && (
          <button
            aria-pressed={effectiveMode === "samples"}
            className={`bj-press hit-44 relative h-8 rounded-md border px-2.5 text-footnote ${
              effectiveMode === "samples"
                ? "border-ink bg-wash font-semibold text-ink"
                : "border-rule bg-card text-muted not-disabled:hover:bg-wash"
            }`}
            onClick={() => {
              onModeChange("samples");
            }}
            type="button"
          >
            {m.samples}
          </button>
        )}
        <button
          aria-pressed={effectiveMode === "custom"}
          className={`bj-press hit-44 relative h-8 rounded-md border px-2.5 text-footnote ${
            effectiveMode === "custom"
              ? "border-ink bg-wash font-semibold text-ink"
              : "border-rule bg-card text-muted not-disabled:hover:bg-wash"
          }`}
          onClick={() => {
            onModeChange("custom");
          }}
          type="button"
        >
          {m.customInput}
        </button>
      </div>
      {canRun && (
        <Button loading={running} onClick={onRun} size="sm" variant="primary">
          {!running && <Play size={14} />}
          {m.run}
        </Button>
      )}
    </div>
  );
};

export type SamplePreviewProps = {
  readonly samples: readonly SampleTest[];
  readonly selectedIndex: number;
  readonly onSelectIndex: (index: number) => void;
};

const renderValueOrEmpty = (m: Messages, value: string): string =>
  value.length > 0 ? value : m.emptyOutput;

export const SamplePreview = ({
  onSelectIndex,
  samples,
  selectedIndex,
}: SamplePreviewProps): JSX.Element | null => {
  const m = useMessages();
  const safeIndex = Math.min(selectedIndex, Math.max(0, samples.length - 1));
  const current = samples[safeIndex];
  if (current === undefined) {
    return null;
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5">
        {samples.map((_, index) => {
          const isSelected = index === safeIndex;
          return (
            <button
              aria-pressed={isSelected}
              className={`bj-press hit-44 relative h-8 rounded-md border px-2.5 text-footnote ${
                isSelected
                  ? "border-ink bg-wash font-semibold text-ink"
                  : "border-rule bg-card text-muted not-disabled:hover:bg-wash"
              }`}
              // eslint-disable-next-line @eslint-react/no-array-index-key -- positional problem samples
              key={index}
              onClick={() => {
                onSelectIndex(index);
              }}
              type="button"
            >
              {formatTestLabel(index, m)}
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <span className="text-caption text-faint">{m.input}</span>
          <pre className="m-0 max-h-40 overflow-auto rounded-md border border-rule bg-wash2 px-2.5 py-2 font-mono text-footnote/5 whitespace-pre text-ink">
            {current.input}
          </pre>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-caption text-faint">{m.expectedOutput}</span>
          <pre className="m-0 max-h-40 overflow-auto rounded-md border border-rule bg-wash2 px-2.5 py-2 font-mono text-footnote/5 whitespace-pre text-ink">
            {current.expected === undefined
              ? m.noExpected
              : renderValueOrEmpty(m, current.expected)}
          </pre>
        </div>
      </div>
    </div>
  );
};

export type CustomInputFormProps = {
  readonly input: string;
  readonly onInputChange: (value: string) => void;
  readonly expected: string;
  readonly onExpectedChange: (value: string) => void;
  readonly disabled: boolean;
};

export const CustomInputForm = ({
  disabled,
  expected,
  input,
  onExpectedChange,
  onInputChange,
}: CustomInputFormProps): JSX.Element => {
  const m = useMessages();
  return (
    <div className="flex flex-col gap-2.5">
      <label className="flex flex-col gap-1 text-caption text-faint">
        <span>{m.input}</span>
        <textarea
          aria-label={m.customInput}
          className="min-h-24 resize-y rounded-md border border-rule bg-card px-2.5 py-2 font-mono text-footnote/5 text-ink focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-def"
          disabled={disabled}
          onChange={(event) => {
            onInputChange(event.target.value);
          }}
          rows={4}
          spellCheck={false}
          value={input}
        />
      </label>
      <label className="flex flex-col gap-1 text-caption text-faint">
        <span>{m.expectedOutput}</span>
        <textarea
          aria-label={m.expectedOutput}
          className="min-h-20 resize-y rounded-md border border-rule bg-card px-2.5 py-2 font-mono text-footnote/5 text-ink focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-def"
          disabled={disabled}
          onChange={(event) => {
            onExpectedChange(event.target.value);
          }}
          placeholder={m.optional}
          rows={3}
          spellCheck={false}
          value={expected}
        />
      </label>
    </div>
  );
};
