import type { JSX, ReactNode } from "react";

import type { ClarificationTime, ProblemSummary } from "@better-judge/contract";

import type { Message, Thread } from "./threads.ts";
import type { QuestionTexts } from "./use-question-texts.ts";

import { RetryButton } from "../../kit/primitives/button.tsx";
import { Clock, Megaphone } from "../../kit/primitives/icons.tsx";
import { CopyIcon } from "../parts/copy-icon.tsx";
import { describeUiError, formatInlineError } from "../parts/error-view.ts";
import { formatShortDate } from "../parts/format.ts";

const formatTime = ({ sentAt, serverTime }: ClarificationTime): ReactNode =>
  sentAt === undefined ? (
    serverTime.text
  ) : (
    <time dateTime={new Date(sentAt).toISOString()}>{formatShortDate(sentAt)}</time>
  );

const NewMark = (): JSX.Element => (
  <span className="flex-none rounded-full bg-brand-mark px-2 py-0.5 text-caption font-semibold text-white">
    Новое
  </span>
);

type MessageTextProps = {
  readonly message: Message;
  readonly failures: QuestionTexts["failures"];
};

const MessageText = ({ failures, message }: MessageTextProps): JSX.Element => {
  const failure = failures.get(message.id);
  if (failure === undefined) {
    return <p className="m-0 wrap-anywhere whitespace-pre-wrap">{message.body?.trimEnd()}</p>;
  }
  const text = formatInlineError(failure.error, "Не удалось загрузить текст");
  return (
    <div className="flex flex-wrap items-center gap-3 text-footnote text-bad" role="alert">
      <span className="min-w-0 wrap-anywhere">{text}</span>
      <CopyIcon compact text={text} title="Скопировать ошибку" />
      <RetryButton
        onClick={failure.retry}
        retryAt={describeUiError(failure.error).retryAt}
        size="sm"
        variant="secondary"
      />
    </div>
  );
};

const Answer = ({
  children,
  isNew,
  message,
}: {
  readonly children: ReactNode;
  readonly isNew: boolean;
  readonly message: Message;
}): JSX.Element => (
  <div className="rounded-lg border border-rule bg-card px-4 py-3">
    <div className="mb-1.5 flex min-h-6 items-center gap-2 text-footnote text-muted">
      <span className="font-semibold text-ink">
        {message.kind === "announcement" ? "Ответ жюри всем" : "Ответ жюри"}
      </span>
      <span className="flex-1">{formatTime(message)}</span>
      {isNew && <NewMark />}
    </div>
    {children}
  </div>
);

const ThreadHead = ({
  head,
  problem,
}: {
  readonly head: Message;
  readonly problem: ProblemSummary | undefined;
}): JSX.Element => {
  if (head.kind !== "question") {
    return (
      <>
        <Megaphone className="flex-none text-thm" size={20} />
        {head.kind === "announcement" ? "Объявление жюри" : "Сообщение от жюри"}
      </>
    );
  }
  return <QuestionProblem problem={problem} />;
};

export const QuestionProblem = ({
  problem,
}: {
  readonly problem: ProblemSummary | undefined;
}): JSX.Element => {
  if (problem === undefined) {
    return <>Весь контест</>;
  }
  return (
    <>
      <span className="flex h-6 min-w-6 flex-none items-center justify-center rounded-md border border-rule2 px-1 text-caption">
        {problem.shortName}
      </span>
      <span className="min-w-0 wrap-anywhere">{problem.title}</span>
    </>
  );
};

/** A subject made from the first words of the text adds nothing next to it. */
const hasOwnSubject = ({ body = "", subject }: Message): boolean => {
  const plain = subject.replace(/(?:…|\.\.\.)$/u, "");
  return plain !== "" && !body.replaceAll(/\s+/gu, " ").trim().startsWith(plain);
};

const HeadSubject = ({
  head,
  isNew,
  problem,
}: {
  readonly head: Message;
  readonly isNew: boolean;
  readonly problem: ProblemSummary | undefined;
}): JSX.Element | null => {
  const subject = hasOwnSubject(head) ? head.subject : "";
  // A question names its problem in the heading; a message from the jury has no other place for it.
  const isAboutProblem = head.kind !== "question" && problem !== undefined;
  if (subject === "" && !isNew && !isAboutProblem) {
    return null;
  }
  return (
    <div className="flex items-start gap-3">
      <p className="m-0 flex-1 font-semibold wrap-anywhere">
        {isAboutProblem ? [problem.shortName, subject].filter(Boolean).join(". ") : subject}
      </p>
      {isNew && <NewMark />}
    </div>
  );
};

export type QuestionThreadProps = {
  readonly thread: Thread;
  readonly problems: readonly ProblemSummary[];
  readonly failures: QuestionTexts["failures"];
  readonly newIds: ReadonlySet<string>;
};

export const QuestionThread = ({
  failures,
  newIds,
  problems,
  thread: { answers, head },
}: QuestionThreadProps): JSX.Element => {
  const problem = problems.find(({ id }) => id === head.problemId);
  const isNew = newIds.has(head.id);
  return (
    <article className="grid gap-x-8 gap-y-3 border-b border-rule py-6 md:grid-cols-[15rem_minmax(0,1fr)]">
      <header className="flex items-start justify-between gap-x-3 md:flex-col md:justify-start md:gap-y-1">
        <h2 className="m-0 flex min-w-0 items-center gap-2 text-subhead font-semibold text-ink">
          <ThreadHead head={head} problem={problem} />
          {head.kind !== "question" && <span className="sr-only">{head.subject}</span>}
        </h2>
        <span className="flex-none text-footnote/6 text-muted">{formatTime(head)}</span>
      </header>
      <div className="flex max-w-[680px] min-w-0 flex-col gap-3 text-subhead text-ink">
        {head.kind === "question" || head.quote === undefined ? (
          <>
            <HeadSubject head={head} isNew={isNew} problem={problem} />
            <MessageText failures={failures} message={head} />
          </>
        ) : (
          // An answer to everybody about a question that somebody else asked.
          <>
            <HeadSubject head={head} isNew={false} problem={problem} />
            <p className="m-0 wrap-anywhere whitespace-pre-wrap">{head.quote}</p>
            <Answer isNew={isNew} message={head}>
              <MessageText failures={failures} message={head} />
            </Answer>
          </>
        )}
        {answers.map((message) => (
          <Answer isNew={newIds.has(message.id)} key={message.id} message={message}>
            <MessageText failures={failures} message={message} />
          </Answer>
        ))}
        {head.kind === "question" && !head.isAnswered && answers.length === 0 && (
          <div className="flex items-center gap-1.5 text-footnote text-muted">
            <Clock size={14} />
            Жюри ещё не ответило
          </div>
        )}
      </div>
    </article>
  );
};
