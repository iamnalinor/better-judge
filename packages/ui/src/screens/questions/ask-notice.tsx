import { type JSX, useRef } from "react";

import type { QuestionDraft } from "./question-draft.ts";

import { type Messages, ru, useMessages } from "../../i18n/messages.ts";
import { CopyIcon } from "../parts/copy-icon.tsx";
import { type ErrorCopy, errorPanelSummary } from "../parts/error-view.ts";
import { unknownNotice } from "./use-ask-question.ts";

export const QuestionDiagnostic = ({ text }: { readonly text: string }): JSX.Element => {
  const m = useMessages();
  const diagnosticRef = useRef<HTMLElement>(null);
  return (
    <div className="flex items-start gap-1">
      <code
        className="min-w-0 pt-1 font-mono text-caption wrap-anywhere whitespace-pre-wrap text-muted"
        ref={diagnosticRef}
      >
        {text}
      </code>
      <CopyIcon compact copySource={diagnosticRef} text={text} title={m.copyError} />
    </div>
  );
};

const AskNotice = ({ copy }: { readonly copy: ErrorCopy }): JSX.Element => {
  const m = useMessages();
  const isUnknown = copy.kind === "submitOutcomeUnknown";
  const isServerError = copy.serverErrorDetail !== undefined;
  const hasTitle =
    !isServerError && !isUnknown && copy.kind !== "offline" && copy.kind !== "timeout";
  const summary = errorPanelSummary(copy);
  const diagnostic = summary === copy.description ? "" : summary;
  return (
    <div
      className={`flex flex-col gap-1 rounded-lg px-3.5 py-3 text-footnote text-ink ${isUnknown ? "bg-warn-bg" : "bg-bad-bg"}`}
      role="alert"
    >
      <p className="m-0 text-muted">
        {hasTitle && <strong className="font-semibold text-ink">{copy.title}. </strong>}
        {isServerError ? (
          <>
            <strong className="font-semibold text-ink">{m.serverError}</strong>
            {copy.serverErrorDetail}
          </>
        ) : (
          copy.description
        )}
      </p>
      {diagnostic !== "" && <QuestionDiagnostic text={diagnostic} />}
    </div>
  );
};

export const noticeOf = (
  unresolved: QuestionDraft["unresolved"],
  error: ErrorCopy | undefined,
  m: Messages = ru,
): ErrorCopy | undefined =>
  unresolved === undefined || error?.kind === "submitOutcomeUnknown"
    ? error
    : unknownNotice(unresolved.failure, m);

export const AskStatus = ({
  isClosed,
  notice,
}: {
  readonly isClosed: boolean;
  readonly notice: ErrorCopy | undefined;
}): JSX.Element | null => {
  const m = useMessages();
  if (notice !== undefined) {
    return <AskNotice copy={notice} />;
  }
  return isClosed ? <p className="m-0 text-footnote text-muted">{m.questionsClosed}</p> : null;
};
