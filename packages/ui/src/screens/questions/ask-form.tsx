import { type JSX, type KeyboardEvent, useEffect, useId, useRef } from "react";

import {
  problemId as brandProblemId,
  type ClarificationQuestion,
  type ClarsFeature,
  type ContestRef,
  type ProblemId,
  type ProblemSummary,
} from "@better-judge/contract";

import type { ErrorCopy } from "../parts/error-view.ts";

import { useSession } from "../../app/contest-app-provider.tsx";
import { Button, useRetryCountdown } from "../../kit/primitives/button.tsx";
import { Field, TextInput } from "../../kit/primitives/field.tsx";
import { ChevronDown } from "../../kit/primitives/icons.tsx";
import { Kbd, useKeyboardShortcuts } from "../../kit/primitives/kbd.tsx";
import { useClars } from "../parts/clars-query.ts";
import { formatProblemLabel } from "../parts/format.ts";
import { useContestStatusQuery } from "../parts/session-queries.ts";
import { AskStatus, noticeOf } from "./ask-notice.tsx";
import { questionDraftKey, useQuestionFields } from "./question-draft.ts";
import { useAskQuestion } from "./use-ask-question.ts";

const ProblemSelect = ({
  disabled,
  id,
  onChange,
  problems,
  value,
}: {
  readonly disabled: boolean;
  readonly id: string;
  readonly onChange: (id: ProblemId | undefined) => void;
  readonly problems: readonly ProblemSummary[];
  readonly value: ProblemId | undefined;
}): JSX.Element => (
  <div className="relative">
    <select
      className="h-[46px] w-full appearance-none rounded-md border border-rule2 bg-card pr-10 pl-3.5 text-subhead text-ellipsis text-ink outline-offset-0 disabled:opacity-60"
      disabled={disabled}
      id={id}
      onChange={(event) => {
        const next = event.target.value;
        onChange(next === "" ? undefined : brandProblemId(next));
      }}
      value={value ?? ""}
    >
      <option value="">Весь контест</option>
      {problems.map((problem) => (
        <option key={problem.id} value={problem.id}>
          {formatProblemLabel(problem, problem.id)}
        </option>
      ))}
    </select>
    <ChevronDown
      className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-faint"
      size={16}
    />
  </div>
);

type AskFieldsProps = {
  readonly change: (part: Partial<ClarificationQuestion>) => void;
  readonly clars: ClarsFeature | undefined;
  readonly isPending: boolean;
  readonly isUnknown: boolean;
  readonly problems: readonly ProblemSummary[] | undefined;
  readonly question: ClarificationQuestion;
};

const NO_PROBLEMS: readonly ProblemSummary[] = [];

const AskFields = ({
  change,
  clars,
  isPending,
  isUnknown,
  problems = NO_PROBLEMS,
  question,
}: AskFieldsProps): JSX.Element => {
  const id = useId();
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const field = bodyRef.current;
    if (field !== null) {
      field.setSelectionRange(field.value.length, field.value.length);
    }
  }, []);
  const isTooLong = clars?.isLikelyTooLong?.(question) === true;
  return (
    <>
      <Field id={`${id}-problem`} label="Задача">
        <ProblemSelect
          disabled={isPending || isUnknown}
          id={`${id}-problem`}
          onChange={(problemId) => {
            change({ problemId });
          }}
          problems={problems}
          value={question.problemId}
        />
      </Field>
      {clars?.hasSubject === true && (
        <Field id={`${id}-subject`} label="Тема">
          <TextInput
            className="text-subhead"
            disabled={isUnknown}
            id={`${id}-subject`}
            onChange={(event) => {
              change({ subject: event.target.value });
            }}
            placeholder="Если пусто, возьмём начало вопроса"
            readOnly={isPending}
            value={question.subject ?? ""}
          />
        </Field>
      )}
      <Field
        id={`${id}-body`}
        label="Вопрос"
        {...(isTooLong && {
          hint: "Вопрос длинный, сервер может его не принять. Лучше сократить.",
        })}
      >
        <textarea
          aria-describedby={isTooLong ? `${id}-body-hint` : undefined}
          className="block w-full resize-none rounded-md border border-rule2 bg-card px-3.5 py-3 text-subhead text-ink outline-offset-0 disabled:opacity-60"
          data-modal-focus=""
          disabled={isUnknown}
          id={`${id}-body`}
          onChange={(event) => {
            change({ body: event.target.value });
          }}
          placeholder="Что непонятно?"
          readOnly={isPending}
          ref={bodyRef}
          rows={6}
          value={question.body}
        />
      </Field>
    </>
  );
};

const AskFooter = ({
  canSend,
  isPending,
  isUnknown,
}: {
  readonly canSend: boolean;
  readonly isPending: boolean;
  readonly isUnknown: boolean;
}): JSX.Element => {
  const { labels } = useKeyboardShortcuts();
  const className = "max-sm:flex-1";
  const footerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (isUnknown) {
      footerRef.current?.querySelector("button")?.focus();
    }
  }, [isUnknown]);
  return (
    <div className="flex items-center justify-end gap-3" ref={footerRef}>
      {isUnknown ? (
        <Button className={className} data-modal-focus="" type="submit" variant="primary">
          Перейти в вопросы
        </Button>
      ) : (
        <>
          <Kbd keys={[labels.mod, labels.enter]} />
          <Button
            className={className}
            disabled={!canSend}
            loading={isPending}
            type="submit"
            variant="primary"
          >
            {isPending ? "Отправляем" : "Отправить"}
          </Button>
        </>
      )}
    </div>
  );
};

const useCanSend = (
  question: ClarificationQuestion,
  isPending: boolean,
  error: ErrorCopy | undefined,
): boolean => {
  const wait = useRetryCountdown(error?.retryAt);
  return !isPending && wait === 0 && question.body.trim() !== "";
};

export type AskFormProps = {
  readonly contestRef: ContestRef;
  readonly userId: string;
  readonly problemId?: ProblemId | undefined;
  readonly onClose: () => void;
};

export const AskForm = ({ contestRef, onClose, problemId, userId }: AskFormProps): JSX.Element => {
  const clars = useSession(contestRef)?.clars;
  const { data: status } = useContestStatusQuery(contestRef);
  const draftKey = questionDraftKey(contestRef, userId);
  const { change, unresolved, question } = useQuestionFields(draftKey, problemId);
  const { error, isPending, openQuestions, send } = useAskQuestion(contestRef, userId);
  const notice = noticeOf(unresolved, error);
  const isUnknown = !isPending && notice?.kind === "submitOutcomeUnknown";
  // A restored draft or a form opened earlier must not outlast the right to ask.
  const isClosed = useClars(contestRef)?.canAsk === false;
  const canSend = useCanSend(question, isPending, error) && !isClosed;

  const submit = (): void => {
    if (isUnknown) {
      onClose();
      openQuestions();
      return;
    }
    if (canSend) {
      send(question, onClose);
    }
  };
  const submitOnKeys = (event: KeyboardEvent): void => {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
      event.preventDefault();
    }
    if (event.key !== "Enter" || event.repeat || !(event.ctrlKey || event.metaKey)) {
      return;
    }
    event.preventDefault();
    submit();
  };

  return (
    <form
      className="flex flex-col gap-4"
      onKeyDown={submitOnKeys}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <AskFields
        change={change}
        clars={clars}
        isPending={isPending}
        isUnknown={isUnknown}
        problems={status?.problems}
        question={question}
      />
      {!isPending && <AskStatus isClosed={isClosed} notice={notice} />}
      <AskFooter canSend={canSend} isPending={isPending} isUnknown={isUnknown} />
    </form>
  );
};
