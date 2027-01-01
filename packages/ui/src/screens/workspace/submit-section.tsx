import { type JSX, useRef } from "react";

import { type Messages, useMessages } from "../../i18n/messages.ts";
import { Tip } from "../../kit/overlays/tooltip.tsx";
import { Button } from "../../kit/primitives/button.tsx";
import { Check, Spinner, Upload } from "../../kit/primitives/icons.tsx";
import { keysText, SHORTCUTS } from "../../kit/primitives/kbd.tsx";
import { CopyIcon } from "../parts/copy-icon.tsx";
import { type ErrorCopy, errorPanelSummary, withCopyableMessage } from "../parts/error-view.ts";

export type SubmitNoticeProps = {
  readonly error: ErrorCopy | null;
  readonly onCheckRuns: () => void;
  readonly onDismiss: () => void;
};

/** Displays submit errors, with a dedicated no-retry recovery banner for submitOutcomeUnknown. */
export const SubmitErrorBanner = ({
  error,
  onCheckRuns,
  onDismiss,
}: SubmitNoticeProps): JSX.Element | null => {
  const m = useMessages();
  const errorRef = useRef<HTMLElement>(null);
  if (error === null) {
    return null;
  }
  const copy = withCopyableMessage(error);
  const isOutcomeUnknown = copy.kind === "submitOutcomeUnknown";
  // For a lost receipt this line is always the same request and a server failure. It says nothing new.
  const diagnostic = isOutcomeUnknown ? "" : errorPanelSummary(copy);

  return (
    <div
      className={`flex flex-col gap-2 border-b border-rule px-4 py-3 text-footnote ${isOutcomeUnknown ? "bg-warn-bg text-ink" : "bg-bad-bg text-ink"}`}
      role="alert"
    >
      <div className="flex flex-col gap-0.5">
        <span className="font-semibold text-ink">{copy.title}</span>
        {copy.description !== "" && <span className="text-muted">{copy.description}</span>}
        {diagnostic !== "" && (
          <div className="flex items-start gap-1">
            <code
              className="min-w-0 font-mono text-caption wrap-break-word whitespace-pre-wrap text-muted"
              ref={errorRef}
            >
              {diagnostic}
            </code>
            <CopyIcon compact copySource={errorRef} text={diagnostic} title={m.copyError} />
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {isOutcomeUnknown && (
          <Button onClick={onCheckRuns} size="sm" variant="primary">
            {m.check}
          </Button>
        )}
        <Button onClick={onDismiss} size="sm" variant="ghost">
          {m.dismiss}
        </Button>
      </div>
    </div>
  );
};

export type SubmitButtonGroupProps = {
  readonly submittable: boolean;
  readonly tall?: boolean;
  readonly sending: boolean;
  readonly justSent: boolean;
  readonly canSubmit: boolean;
  readonly blockingNotice: null | string;
  readonly onSubmit: () => void;
};

const SubmitGlyph = ({
  isJustSent,
  isSending,
}: {
  readonly isSending: boolean;
  readonly isJustSent: boolean;
}): JSX.Element => {
  if (isSending) {
    return <Spinner size={14} />;
  }
  return isJustSent ? <Check size={14} /> : <Upload size={14} />;
};

const submitButtonText = (m: Messages, isSending: boolean, isJustSent: boolean): string => {
  if (isSending) {
    return m.submitting;
  }
  return isJustSent ? m.submitted : m.submit;
};

/** Submit action whose disabled state follows `ProblemDetails.submittable`, annotated with blocking DeadlineNote when present. */
export const SubmitButtonGroup = ({
  blockingNotice,
  canSubmit,
  justSent,
  onSubmit,
  sending,
  submittable,
  tall = false,
}: SubmitButtonGroupProps): JSX.Element => {
  const m = useMessages();
  const closedTip = submittable ? null : blockingNotice;

  return (
    <Tip className="inline-flex flex-none" inDock={tall} label={closedTip}>
      <button
        className={`bj-press hit-44 relative flex items-center gap-1.5 rounded-md border-0 px-3 ${tall ? "min-h-11 text-subhead" : "h-8 text-footnote"} font-semibold whitespace-nowrap ${canSubmit || justSent ? "bg-ink text-paper not-disabled:hover:bg-ink-hover" : "bg-wash text-muted"}`}
        data-bj-control="submit"
        disabled={!canSubmit}
        onClick={onSubmit}
        title={closedTip === null ? keysText(SHORTCUTS.submit) : undefined}
        type="button"
      >
        <SubmitGlyph isJustSent={justSent} isSending={sending} />
        {submitButtonText(m, sending, justSent)}
      </button>
    </Tip>
  );
};
