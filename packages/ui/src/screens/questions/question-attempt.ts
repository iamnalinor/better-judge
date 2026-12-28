import type { ClarificationQuestion } from "@better-judge/contract";

import type { ToastOwner } from "./session-toast.ts";

import {
  didUpdateQuestionDraft,
  type QuestionDraft,
  questionDraftKey,
  type QuestionFailure,
  withoutMark,
} from "./question-draft.ts";

/**
One press of the send button. Its mark in the draft keeps other tabs from sending the same text. The
owner is the participant who pressed it, whoever is signed in by the time of a request.
*/
export type Attempt = {
  readonly id: string;
  readonly owner: ToastOwner;
  readonly question: ClarificationQuestion;
};

/** Another tab has taken the draft over: it changed the text or is sending the same question. */
export class DraftTakenError extends Error {
  override readonly name = "DraftTakenError";
}

/** The browser refuses to mark the draft, so another tab could send the same question. */
export class DraftRefusedError extends Error {
  override readonly name = "DraftRefusedError";
}

export const createAttempt = (owner: ToastOwner, question: ClarificationQuestion): Attempt => ({
  // Unlike randomUUID, this also works on sites without HTTPS.
  id: crypto.getRandomValues(new Uint32Array(2)).join("-"),
  owner,
  question,
});

const keyOf = ({ owner }: Attempt): string => questionDraftKey(owner.ref, owner.userId);

const draftOf = ({ body, subject = "", problemId }: ClarificationQuestion): QuestionDraft => ({
  body,
  subject,
  ...(problemId !== undefined && { problemId }),
});

/** A question can appear this long after the reply was lost. */
export const ARRIVAL_MS = 10_000;

const mark = async (
  attempt: Attempt,
  isExpected: (current: QuestionDraft) => boolean,
  next: QuestionDraft,
): Promise<void> => {
  let isMarked: boolean;
  try {
    isMarked = await didUpdateQuestionDraft(
      keyOf(attempt),
      (current) => (isExpected(current) ? next : undefined),
      { requiresShared: true },
    );
  } catch (error) {
    throw new DraftRefusedError("The draft cannot be marked", { cause: error });
  }
  if (!isMarked) {
    throw new DraftTakenError();
  }
};

/** Goes before the first request: from here on no other tab can send this draft. */
export const reserveDraft = async (attempt: Attempt): Promise<void> => {
  const { id, question } = attempt;
  const draft = draftOf(question);
  await mark(
    attempt,
    ({ body, subject, unresolved }) =>
      unresolved === undefined && body === draft.body && subject === draft.subject,
    { ...draft, unresolved: { attempt: id, sentAt: Date.now() } },
  );
};

/** A reload between the POST and its response must be able to recognise the question in the list. */
export const markSending = async (attempt: Attempt, before: readonly string[]): Promise<void> => {
  const { id, question } = attempt;
  await mark(attempt, ({ unresolved }) => unresolved?.attempt === id, {
    ...draftOf(question),
    unresolved: { attempt: id, before, sentAt: Date.now() },
  });
};

export const clearSent = async (attempt: Attempt): Promise<void> => {
  try {
    await didUpdateQuestionDraft(keyOf(attempt), ({ unresolved }) =>
      unresolved?.attempt === attempt.id ? null : undefined,
    );
  } catch {
    // The question has arrived all the same. The next check of the list removes its draft.
  }
};

/** With a `failure` the outcome is unknown and the mark stays. Without one the draft is free again. */
export const didReleaseDraft = async (
  attempt: Attempt,
  failure?: QuestionFailure,
): Promise<boolean> => {
  try {
    return await didUpdateQuestionDraft(keyOf(attempt), (current) => {
      const { unresolved } = current;
      if (unresolved?.attempt !== attempt.id) {
        return;
      }
      return failure === undefined
        ? withoutMark(current)
        : { ...current, unresolved: { ...unresolved, at: Date.now() + ARRIVAL_MS, failure } };
    });
  } catch {
    // The mark stays, so the question can only be released after a look at the list.
    return false;
  }
};
