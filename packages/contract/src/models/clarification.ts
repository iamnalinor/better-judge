import type { ProblemId } from "../refs.ts";

export type ClarificationTime =
  | {
      /** Milliseconds since the Unix epoch. */
      readonly sentAt: number;
      readonly serverTime?: never;
    }
  | {
      readonly sentAt?: never;
      /** Judge-local wall clock without a UTC offset. The viewer supplies the localized label. */
      readonly serverTime: { readonly text: string };
    };

type ClarificationHead = ClarificationTime & {
  readonly id: string;
  /** Without the problem's short name. Empty when the author gave none. */
  readonly subject: string;
  /** Missing when the message concerns the whole contest or an unknown problem. */
  readonly problemId?: ProblemId;
};

export type ClarificationSummary = ClarificationHead & {
  /**
  - `question`: the participant asked the jury.
  - `personal`: the jury wrote to this participant, usually to answer a question.
  - `announcement`: the jury wrote to everybody, which can also be a public answer.
  */
  readonly kind: "announcement" | "personal" | "question";
  /** A message from the jury that the participant has not opened. */
  readonly isUnread: boolean;
  /** The jury has answered this question. */
  readonly isAnswered: boolean;
};

export type Clarification = ClarificationHead & {
  readonly body: string;
  /** The question that the message quotes before its body. */
  readonly quote?: string;
};

export type ClarificationList = {
  readonly messages: readonly ClarificationSummary[];
  /** The judge accepts questions from this participant now. */
  readonly canAsk: boolean;
};

export type ClarificationQuestion = {
  /** Missing for a question about the whole contest. */
  readonly problemId?: ProblemId | undefined;
  readonly subject?: string | undefined;
  readonly body: string;
};

/** The judge normalizes line endings and appends a newline. Leading indentation is significant. */
export const questionText = (body: string): string => body.replaceAll("\r\n", "\n").trimEnd();

export const isSameQuestion = (
  stored: ClarificationQuestion,
  sent: ClarificationQuestion,
): boolean =>
  stored.problemId === sent.problemId && questionText(stored.body) === questionText(sent.body);

const subjectText = (subject = ""): string => subject.replaceAll(/\s+/gu, " ").trim();

/** The judge fills in an empty subject itself, so only a subject the participant gave can differ. */
export const isDeliveredQuestion = (
  stored: ClarificationQuestion,
  sent: ClarificationQuestion,
): boolean => {
  const subject = subjectText(sent.subject);
  return (
    isSameQuestion(stored, sent) && (subject === "" || subjectText(stored.subject) === subject)
  );
};
