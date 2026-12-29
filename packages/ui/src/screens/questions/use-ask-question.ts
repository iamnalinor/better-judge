import { useIsMutating } from "@tanstack/react-query";

import {
  type ClarificationQuestion,
  type ContestRef,
  isProviderError,
  type ProviderError,
  providerError,
} from "@better-judge/contract";

import {
  useContestApp,
  useContestMutation,
  useRouterAdapter,
} from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";
import { type Messages, useMessages } from "../../i18n/messages.ts";
import { contestHref } from "../../router/paths.ts";
import { clarsRetryAt, noteClarsLimit, useClarsLimit } from "../parts/clars-limit.ts";
import { describeUiError, type ErrorCopy, errorPanelSummary } from "../parts/error-view.ts";
import { acquireAttemptLock } from "./attempt-lock.ts";
import {
  type Attempt,
  clearSent,
  createAttempt,
  didReleaseDraft,
  DraftRefusedError,
  DraftTakenError,
  markSending,
  reserveDraft,
} from "./question-attempt.ts";
import { formatQuestionFailure, questionDraftKey, type QuestionFailure } from "./question-draft.ts";
import { isActiveOwner, pushSessionToast, type ToastOwner } from "./session-toast.ts";

const attemptLocks = new Map<string, () => void>();

const releaseAttemptLock = (attemptId: string): void => {
  const release = attemptLocks.get(attemptId);
  if (release === undefined) {
    return;
  }
  attemptLocks.delete(attemptId);
  release();
};

const clearAndRelease = async (attempt: Attempt): Promise<void> => {
  try {
    await clearSent(attempt);
  } finally {
    releaseAttemptLock(attempt.id);
  }
};

const didReleaseAfterFailure = async (
  attempt: Attempt,
  lost: QuestionFailure | undefined,
): Promise<boolean> => {
  try {
    return await didReleaseDraft(attempt, lost);
  } finally {
    releaseAttemptLock(attempt.id);
  }
};

const runAskAttempt = async (
  app: ReturnType<typeof useContestApp>,
  attempt: Attempt,
): Promise<void> => {
  const { owner, question } = attempt;
  const checkOwner = (): void => {
    if (!isActiveOwner(app, owner)) {
      throw new OwnerChangedError();
    }
  };
  const release = await acquireAttemptLock(questionDraftKey(owner.ref, owner.userId), attempt.id);
  attemptLocks.set(attempt.id, release);
  await reserveDraft(attempt);
  checkOwner();
  await app.runWithSession(owner.ref, async (session) => {
    checkOwner();
    if (session.clars?.ask === undefined) {
      throw new Error("Questions are unavailable");
    }
    await session.clars.ask(question, undefined, async (before) => {
      await markSending(attempt, before);
      checkOwner();
    });
  });
};

/** Another participant has signed in before the question left. It must not go in their name. */
class OwnerChangedError extends Error {
  override readonly name = "OwnerChangedError";
}

type AskQuestion = {
  readonly isPending: boolean;
  readonly error: ErrorCopy | undefined;
  readonly send: (question: ClarificationQuestion, onSent: () => void) => void;
  readonly openQuestions: () => void;
};

const unknownDescription = (m: Messages, failure?: QuestionFailure): string => {
  if (failure === undefined) {
    return m.checkQuestions;
  }
  return failure.hasResponse
    ? m.serverError + m.unconfirmedQuestion
    : m.questionLost(m.checkQuestions);
};

export const unknownNotice = (failure: QuestionFailure | undefined, m: Messages): ErrorCopy => ({
  title: m.unconfirmed,
  mask: m.redacted,
  description: unknownDescription(m, failure),
  kind: "submitOutcomeUnknown",
  ...(failure !== undefined && {
    summary: formatQuestionFailure(failure, m),
    ...(failure.hasResponse && { serverErrorDetail: m.unconfirmedQuestion }),
  }),
});

/** Store the redacted technical summary independently of the language of the open form. */
const questionFailure = (error: ProviderError, copy = describeUiError(error)): QuestionFailure => {
  const status = error.requestDiagnostic?.status ?? error.httpStatus;
  const summary = errorPanelSummary(copy);
  const diagnostic =
    error.diagnosticKey === undefined ? {} : { diagnosticKey: error.diagnosticKey };
  if (status === undefined) {
    return { hasResponse: false, summary, ...diagnostic };
  }
  // The shared diagnostic normally omits successful HTTP statuses, even for an unreadable reply.
  const shouldShowStatus = status < 400 && error.httpStatus === undefined;
  return {
    hasResponse: true,
    summary: shouldShowStatus ? `HTTP ${status}, ${summary}` : summary,
    ...diagnostic,
  };
};

/** The question has not left this browser. */
const describeUnsent = (m: Messages, error: unknown): ErrorCopy | undefined => {
  if (error instanceof DraftTakenError) {
    return {
      title: m.notSent,
      description: m.draftTaken,
    };
  }
  if (error instanceof DraftRefusedError) {
    const { summary = "" } = describeUiError(error.cause, m);
    return {
      title: m.notSent,
      description: m.draftRefused,
      mask: m.redacted,
      summary,
    };
  }
  if (error instanceof OwnerChangedError) {
    return {
      title: m.notSent,
      description: m.ownerChanged,
    };
  }
  return undefined;
};

const describeAskError = (m: Messages, error: unknown): ErrorCopy => {
  const unsent = describeUnsent(m, error);
  if (unsent !== undefined) {
    return unsent;
  }
  const copy = describeUiError(error, m);
  if (isProviderError(error) && error.kind === "submitOutcomeUnknown") {
    return unknownNotice(questionFailure(error), m);
  }
  if (copy.kind === "sessionExpired") {
    return {
      ...copy,
      title: m.notSent,
      description: m.questionExpired,
    };
  }
  return {
    ...copy,
    title: m.notSent,
    description: copy.description === "" ? copy.title : copy.description,
    ...(isProviderError(error) &&
      error.kind === "protocol" &&
      error.retryable && {
        summary: [
          questionFailure(error, copy).summary,
          error.diagnosticKey === undefined ? undefined : m[error.diagnosticKey],
        ]
          .filter(Boolean)
          .join(", "),
      }),
  };
};

/** A reopened form has no error of its own, but the judge's pause still applies to it. */
const askError = (
  m: Messages,
  error: Error | null,
  limit: ReturnType<typeof useClarsLimit>,
): ErrorCopy | undefined => {
  const { retryAt } = limit;
  if (error !== null) {
    const copy = describeAskError(m, error);
    return retryAt > (copy.retryAt ?? 0) ? { ...copy, retryAt } : copy;
  }
  return retryAt > Date.now()
    ? describeAskError(
        m,
        Object.assign(
          providerError(
            { kind: "rateLimited", retryable: true },
            "questions are limited",
            limit.error,
          ),
          { retryAt },
        ),
      )
    : undefined;
};

const keyOfList = ({ ref, userId }: ToastOwner): readonly string[] =>
  contestQueryKeys.clars(ref, userId);

export const useAskQuestion = (ref: ContestRef, userId: string): AskQuestion => {
  const m = useMessages();
  const app = useContestApp();
  const router = useRouterAdapter();
  const navigate = router.useNavigate();
  const { pathname } = router.useLocation();
  const href = contestHref.questions(router.basePath, ref.contestId);
  const clarsKey = contestQueryKeys.clars(ref, userId);
  const mutationKey = [...clarsKey, "ask"];
  const isPending = useIsMutating({ mutationKey, exact: true }) > 0;

  const openQuestions = (): void => {
    void navigate(href);
  };
  const refreshList = (queryKey: readonly string[]): void => {
    void app.queryClient.invalidateQueries({ queryKey, exact: true });
  };
  const limit = useClarsLimit(clarsKey);
  const { error, mutate } = useContestMutation<unknown, Error, Attempt>({
    mutationKey,
    // Offline the question must fail at once instead of leaving later without the participant.
    networkMode: "always",
    mutationFn: async (attempt) => {
      await runAskAttempt(app, attempt);
    },
    // These callbacks belong to the mutation, so they run even when the form is already gone.
    onSuccess: async (_, attempt) => {
      const { owner } = attempt;
      await clearAndRelease(attempt);
      if (!isActiveOwner(app, owner)) {
        return;
      }
      refreshList(keyOfList(owner));
      pushSessionToast(app, owner, {
        title: (m) => m.sent,
        detail: (m) => m.notifyReply,
        tone: "success",
        ...(pathname !== href && { onOpen: openQuestions }),
      });
    },
    onError: async (failure, attempt) => {
      const key = keyOfList(attempt.owner);
      noteClarsLimit({ client: app.queryClient, key }, failure);
      const isUnknown = isProviderError(failure) && failure.kind === "submitOutcomeUnknown";
      const lost = isUnknown ? questionFailure(failure) : undefined;
      const hasReleased = await didReleaseAfterFailure(attempt, lost);
      if (lost === undefined || !hasReleased) {
        return;
      }
      await app.queryClient.cancelQueries({ queryKey: key, exact: true });
      refreshList(key);
    },
  });

  return {
    isPending,
    error: askError(m, error, limit),
    openQuestions,
    send: (question, onSent) => {
      const isLimited = clarsRetryAt({ client: app.queryClient, key: clarsKey }) > Date.now();
      if (isLimited || app.queryClient.isMutating({ mutationKey, exact: true }) > 0) {
        return;
      }
      const owner = { ref, userId, epoch: app.getLogoutEpoch(ref) };
      mutate(createAttempt(owner, question), { onSuccess: onSent });
    },
  };
};
