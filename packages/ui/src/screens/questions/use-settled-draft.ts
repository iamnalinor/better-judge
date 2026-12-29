import { useEffect, useState } from "react";

import {
  type ClarificationList,
  type ClarificationSummary,
  type ContestRef,
  isDeliveredQuestion,
} from "@better-judge/contract";

import type { ContestApp } from "../../app/create-contest-app.ts";
import type { ToastInput } from "../../app/toast-store.ts";
import type { QuestionTexts } from "./use-question-texts.ts";

import { useContestApp } from "../../app/contest-app-provider.tsx";
import { describeUiError } from "../parts/error-view.ts";
import { attemptState, waitForAttemptLock } from "./attempt-lock.ts";
import { ARRIVAL_MS } from "./question-attempt.ts";
import {
  didResolveQuestionDraft,
  formatQuestionFailure,
  type QuestionDraft,
} from "./question-draft.ts";
import { pushSessionToast, type ToastOwner } from "./session-toast.ts";

// Another tab may still wait for the reply (up to 30 s) and then look for the question.
const INTERRUPTED_MS = 45_000;

type Recovery = {
  readonly contestRef: ContestRef;
  readonly userId: string;
  readonly draft: QuestionDraft;
  readonly draftKey: string;
  readonly list: ClarificationList;
  readonly texts: QuestionTexts;
  readonly startedAt: number;
  readonly openedAt: number;
  readonly isFormOpen: boolean;
  readonly isSending: boolean;
  readonly isFetching: boolean;
  readonly failedAt: number | undefined;
  readonly refresh: (options: { readonly cancelRefetch: boolean }) => Promise<unknown>;
};

/** A list read before this moment cannot prove that the question is missing. */
const absenceProvenAfter = (unresolved: QuestionDraft["unresolved"], openedAt: number): number => {
  const { at, sentAt } = unresolved ?? {};
  return at === undefined
    ? (sentAt ?? openedAt) + INTERRUPTED_MS
    : Math.max(at, (sentAt ?? 0) + ARRIVAL_MS);
};

type Result = "clear" | "resume";

const resultToast = ({ unresolved }: QuestionDraft, result: Result): ToastInput => {
  if (result === "clear") {
    return { title: (m) => m.sent, tone: "success" };
  }
  const failure = unresolved?.failure;
  return {
    title: (m) => m.notSent,
    tone: "error",
    ...(failure !== undefined && {
      detail: (m) => formatQuestionFailure(failure, m),
      shouldWrapDetail: true,
    }),
  };
};

/** Tells whether the draft has changed. Without a notice a refusal of the browser would look like no reply. */
export const didResolve = async (
  app: ContestApp,
  {
    draft,
    draftKey,
    owner,
  }: {
    readonly draft: QuestionDraft;
    readonly draftKey: string;
    readonly owner: ToastOwner;
  },
  result: Result,
): Promise<boolean> => {
  try {
    return await didResolveQuestionDraft(draftKey, draft, result);
  } catch (error) {
    pushSessionToast(app, owner, {
      title: (m) => m.draftUpdateFailed,
      tone: "error",
      detail: (m) => describeUiError(error, m).summary ?? "",
      shouldWrapDetail: true,
    });
    return false;
  }
};

/** An old response and local read marks cannot prove that the question is missing. */
const useIsListFresh = ({
  draft,
  startedAt,
  openedAt,
  isSending,
  isFetching,
  failedAt,
  refresh,
}: Recovery): boolean => {
  const { unresolved } = draft;
  const after = absenceProvenAfter(unresolved, openedAt);
  const isStale = unresolved !== undefined && !isSending && startedAt < after;
  const hasTried = failedAt !== undefined && failedAt >= after;
  useEffect(() => {
    if (!isStale || isFetching || hasTried) {
      return;
    }
    // The list query itself waits for Retry-After from the send or any message read.
    const timer = setTimeout(
      () => {
        void refresh({ cancelRefetch: false });
      },
      Math.max(0, after - Date.now()),
    );
    return () => {
      clearTimeout(timer);
    };
  }, [after, hasTried, isFetching, refresh, isStale]);
  return !isStale && failedAt === undefined && !isSending;
};

const addedQuestions = (
  { unresolved }: QuestionDraft,
  { messages }: ClarificationList,
): readonly ClarificationSummary[] =>
  unresolved === undefined
    ? []
    : messages.filter(
        ({ id, kind }) => kind === "question" && unresolved.before?.includes(id) !== true,
      );

/** A new exact match proves delivery at any time. Absence needs a list read after the whole window. */
const resultOf = ({
  added,
  draft,
  isAttemptLive,
  isFresh,
  texts: { texts },
}: Pick<Recovery, "draft" | "texts"> & {
  readonly added: readonly ClarificationSummary[];
  readonly isAttemptLive: boolean;
  readonly isFresh: boolean;
}): Result | undefined => {
  const { at, before } = draft.unresolved ?? {};
  if (before === undefined) {
    return undefined;
  }
  const isFound = added.some(({ id }) => {
    const text = texts.get(id);
    return text !== undefined && isDeliveredQuestion(text, draft);
  });
  if (isFound) {
    return "clear";
  }
  return !isAttemptLive && isFresh && at !== undefined && added.length === 0 ? "resume" : undefined;
};

/** Keeps manual comparison closed while another tab still holds the attempt lock. */
const useIsAttemptLive = (
  draftKey: string,
  unresolved: QuestionDraft["unresolved"],
  refresh: Recovery["refresh"],
): boolean => {
  const attempt = unresolved?.attempt;
  const isInterrupted = unresolved !== undefined && unresolved.at === undefined;
  const [freeKey, setFreeKey] = useState<string | undefined>(undefined);
  const currentKey = isInterrupted ? `${draftKey}:${attempt ?? ""}` : undefined;
  useEffect(() => {
    if (currentKey === undefined) {
      return;
    }
    const controller = new AbortController();
    const watch = async (): Promise<void> => {
      const { signal } = controller;
      const isWaiting = (await attemptState(draftKey, attempt)) !== "free";
      if (isWaiting) {
        await waitForAttemptLock(draftKey, attempt, signal);
      }
      if (signal.aborted) {
        return;
      }
      setFreeKey(currentKey);
      if (isWaiting) {
        void refresh({ cancelRefetch: false });
      }
    };
    void watch();
    return () => {
      controller.abort();
    };
  }, [attempt, currentKey, draftKey, refresh]);
  return currentKey !== undefined && freeKey !== currentKey;
};

/** Only an exact match or a completed search with no new questions can settle the draft. */
export const useSettledDraft = (recovery: Recovery): { readonly canCompare: boolean } => {
  const app = useContestApp();
  const { contestRef, draft, draftKey, isFormOpen, isSending, list, refresh, texts, userId } =
    recovery;
  const epoch = app.getLogoutEpoch(contestRef);
  const isFresh = useIsListFresh(recovery) && !isFormOpen;
  const isAttemptLive = useIsAttemptLive(draftKey, draft.unresolved, refresh);
  const added = addedQuestions(draft, list);
  // Keep the text in the open form and announce the result once the modal no longer covers it.
  // Exact delivery confirmation can clear the draft independently of resend lock state.
  const result =
    isSending || isFormOpen ? undefined : resultOf({ added, draft, isAttemptLive, isFresh, texts });
  useEffect(() => {
    if (result === undefined) {
      return;
    }
    const owner = { ref: contestRef, userId, epoch };
    const settle = async (): Promise<void> => {
      if (await didResolve(app, { draft, draftKey, owner }, result)) {
        pushSessionToast(app, owner, resultToast(draft, result));
      }
    };
    void settle();
  }, [app, contestRef, draft, draftKey, epoch, result, userId]);
  return {
    canCompare:
      isFresh &&
      !isAttemptLive &&
      result === undefined &&
      added.every(({ id }) => !texts.loading.has(id)),
  };
};
