import { type JSX, useId } from "react";

import type { ProblemSummary } from "@better-judge/contract";

import { useMessages } from "../../i18n/messages.ts";
import { Button } from "../../kit/primitives/button.tsx";
import { Spinner } from "../../kit/primitives/icons.tsx";
import { formatShortDate } from "../parts/format.ts";
import { QuestionDiagnostic } from "./ask-notice.tsx";
import { formatQuestionFailure, type QuestionDraft } from "./question-draft.ts";
import { QuestionProblem } from "./question-thread.tsx";

type UnverifiedQuestionProps = {
  readonly draft: QuestionDraft;
  readonly problem: ProblemSummary | undefined;
  readonly failure: JSX.Element | null;
  readonly ready: boolean;
  readonly onResume: () => Promise<void>;
  readonly onClear: () => Promise<void>;
};

const ComparisonStatus = ({
  isLoading,
  ready,
}: {
  readonly isLoading: boolean;
  readonly ready: boolean;
}): JSX.Element => {
  const m = useMessages();
  return (
    <div
      className={`text-footnote text-muted ${isLoading ? "order-last mt-4 flex min-h-10 items-center gap-2 md:col-start-2" : "col-span-full"}`}
      role="status"
    >
      {isLoading && (
        <>
          <Spinner size={14} />
          {m.updating}
        </>
      )}
      {ready && <p className="m-0 mt-0.5">{m.checkList}</p>}
    </div>
  );
};

export const UnverifiedQuestion = ({
  draft,
  failure,
  onClear,
  onResume,
  problem,
  ready,
}: UnverifiedQuestionProps): JSX.Element => {
  const m = useMessages();
  const titleId = useId();
  const sentAt = draft.unresolved?.sentAt;
  const unresolvedFailure = draft.unresolved?.failure;
  const diagnostic =
    unresolvedFailure === undefined ? undefined : formatQuestionFailure(unresolvedFailure, m);
  const isLoading = !ready && failure === null;
  return (
    <section
      aria-labelledby={titleId}
      className="mb-4 rounded-lg bg-warn-bg p-3.5 text-ink sm:-mx-4 sm:mb-6 sm:p-4"
    >
      <h2 className="m-0 text-subhead font-semibold" id={titleId}>
        {m.unconfirmed}
      </h2>
      <div className="grid grid-cols-1 gap-x-8 md:grid-cols-[15rem_minmax(0,1fr)]">
        <ComparisonStatus isLoading={isLoading} ready={ready} />
        <header className="mt-4 flex items-start justify-between gap-x-3 md:flex-col md:justify-start md:gap-y-1">
          <h3 className="m-0 flex min-w-0 items-center gap-2 text-subhead font-semibold">
            <QuestionProblem problem={problem} />
          </h3>
          {sentAt !== undefined && (
            <time
              className="flex-none text-footnote/6 text-muted"
              dateTime={new Date(sentAt).toISOString()}
            >
              {formatShortDate(sentAt, m)}
            </time>
          )}
        </header>
        <div className="mt-3 flex max-w-[680px] min-w-0 flex-col gap-3 text-subhead md:mt-4">
          {draft.subject.trim() !== "" && (
            <p className="m-0 font-semibold wrap-anywhere whitespace-pre-wrap">{draft.subject}</p>
          )}
          <p className="m-0 wrap-anywhere whitespace-pre-wrap">{draft.body}</p>
          {diagnostic !== undefined && <QuestionDiagnostic text={diagnostic} />}
          {failure}
          {ready && (
            <div className="mt-1 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Button
                className="h-auto! min-h-10 max-w-full py-2 whitespace-normal!"
                onClick={() => {
                  void onResume();
                }}
                size="md"
                variant="secondary"
              >
                {m.notListed}
              </Button>
              <Button
                onClick={() => {
                  void onClear();
                }}
                size="md"
                variant="secondary"
              >
                {m.listed}
              </Button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
