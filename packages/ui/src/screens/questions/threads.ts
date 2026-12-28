import {
  type Clarification,
  type ClarificationSummary,
  isSameQuestion,
} from "@better-judge/contract";

/** A message whose text has been read, or could not be. */
export type Message = ClarificationSummary & {
  readonly body?: string;
  readonly quote?: string;
};

export type Thread = { readonly head: Message; readonly answers: readonly Message[] };

export const compareAge = (a: ClarificationSummary, b: ClarificationSummary): number =>
  a.id.localeCompare(b.id, undefined, { numeric: true });

const isAnswerTo = (message: Message, question: Message): boolean =>
  compareAge(message, question) > 0 &&
  message.quote !== undefined &&
  question.body !== undefined &&
  isSameQuestion(
    { body: message.quote, problemId: message.problemId },
    { body: question.body, problemId: question.problemId },
  ) &&
  message.subject === question.subject;

export const withTexts = (
  messages: readonly ClarificationSummary[],
  texts: ReadonlyMap<string, Clarification>,
): readonly Message[] =>
  messages.map((message) => {
    const text = texts.get(message.id);
    return text === undefined
      ? message
      : {
          ...message,
          body: text.body,
          ...(text.quote !== undefined && { quote: text.quote }),
        };
  });

/**
Puts answers under the participant's questions. The judge gives no link between them, only the quoted
question. The latest thread comes first: a new answer raises an old question.
*/
export const buildThreads = (messages: readonly Message[]): readonly Thread[] => {
  const ordered = messages.toSorted(compareAge);
  const threads = new Map<string, { readonly head: Message; readonly answers: Message[] }>();
  for (const message of ordered) {
    const candidates =
      message.kind === "question"
        ? []
        : [...threads.values()].filter(
            ({ head }) => head.kind === "question" && isAnswerTo(message, head),
          );
    // Of two questions with the same text the judge marks the answered one.
    const thread =
      candidates.findLast(({ answers, head }) => head.isAnswered && answers.length === 0) ??
      candidates.at(-1);
    if (thread === undefined) {
      threads.set(message.id, { head: message, answers: [] });
    } else {
      thread.answers.push(message);
    }
  }
  return [...threads.values()].toSorted((a, b) =>
    compareAge(b.answers.at(-1) ?? b.head, a.answers.at(-1) ?? a.head),
  );
};
