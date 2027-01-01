import { type JSX, useLayoutEffect, useRef, useState } from "react";

import type { ClarificationList, ContestRef, ProblemSummary } from "@better-judge/contract";

import {
  useCapabilities,
  useContestApp,
  useDocumentTitle,
  useSessionUser,
} from "../../app/contest-app-provider.tsx";
import { useMessages } from "../../i18n/messages.ts";
import { Empty } from "../../kit/feedback/empty.tsx";
import { QuestionsSkeleton } from "../../kit/feedback/skeletons.tsx";
import { LAYOUT_PAGE } from "../../kit/primitives/brand.tsx";
import { Button, RetryButton } from "../../kit/primitives/button.tsx";
import { NotFoundView } from "../not-found/not-found-view.tsx";
import { questionsLabel, useClarsQuery } from "../parts/clars-query.ts";
import { CopyIcon } from "../parts/copy-icon.tsx";
import { describeUiError, formatInlineError } from "../parts/error-view.ts";
import { PageQueryError } from "../parts/page-query-error.tsx";
import { ContestSessionGate } from "../parts/session-guard.tsx";
import { useContestStatusQuery } from "../parts/session-queries.ts";
import { useContestRoute } from "../parts/use-contest-route.ts";
import { useRetainedFailure } from "../parts/use-retained-failure.ts";
import { useAskModal } from "./ask-button.tsx";
import { questionDraftKey, useQuestionDraft } from "./question-draft.ts";
import { QuestionThread } from "./question-thread.tsx";
import { buildThreads, withTexts } from "./threads.ts";
import { UnverifiedQuestion } from "./unverified-question.tsx";
import { type QuestionTexts, useQuestionTexts } from "./use-question-texts.ts";
import { didResolve, useSettledDraft } from "./use-settled-draft.ts";

export type QuestionsViewProps = {
  readonly contestId?: string;
};

/** Messages that were unread when they came. Reading clears the judge's mark, but not this visit's. */
const useNewIds = (list: ClarificationList): ReadonlySet<string> => {
  const [newIds, setNewIds] = useState<ReadonlySet<string>>(() => new Set());
  const added = list.messages.filter(({ id, isUnread }) => isUnread && !newIds.has(id));
  if (added.length > 0) {
    setNewIds(new Set([...newIds, ...added.map(({ id }) => id)]));
  }
  return newIds;
};

const EmptyQuestions = ({ title }: { readonly title: string }): JSX.Element => (
  <div className="flex min-h-[calc(100dvh-var(--top-bar,61px)-260px)] items-center justify-center">
    <Empty title={title} />
  </div>
);

/** The messages stay on the screen when only an update of the list fails. */
const RefreshFailure = ({
  error,
  inline,
  onRetry,
}: {
  readonly error: unknown;
  readonly inline: boolean;
  readonly onRetry: () => Promise<unknown>;
}): JSX.Element => {
  const m = useMessages();
  const text = formatInlineError(error, { title: m.listFailed, m });
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 text-footnote text-ink ${inline ? "mt-1 min-h-10" : "mb-6 rounded-lg bg-bad-bg px-3.5 py-3"}`}
      role="alert"
    >
      <span className="flex min-w-0 items-center gap-1">
        <span className="min-w-0 wrap-anywhere">{text}</span>
        <CopyIcon compact text={text} title={m.copyError} />
      </span>
      <RetryButton
        onClick={async () => await onRetry()}
        retryAt={describeUiError(error, m).retryAt}
        size="sm"
        variant="secondary"
      />
    </div>
  );
};

type LoadedProps = {
  readonly contestRef: ContestRef;
  readonly list: ClarificationList;
  readonly isFetching: boolean;
  readonly openedAt: number;
  readonly failure: undefined | { readonly error: unknown };
  readonly errorUpdatedAt: number;
  readonly onRetry: () => Promise<unknown>;
  readonly startedAt: number;
  readonly userId: string;
};

/** The jury can close questions before a saved one leaves. Its text must stay within reach. */
const SavedDraftButton = ({ onOpen }: { readonly onOpen: () => void }): JSX.Element => {
  const m = useMessages();
  return (
    <Button onClick={onOpen} variant="secondary">
      {m.questionDraft}
    </Button>
  );
};

const QuestionsHeader = (
  props: LoadedProps & {
    readonly texts: QuestionTexts;
    readonly problems: readonly ProblemSummary[] | undefined;
  },
): JSX.Element => {
  const heading = questionsLabel(props.list, useMessages());
  const { contestRef, failure, onRetry, problems, userId } = props;
  const app = useContestApp();
  const { draft, draftKey } = useDraftFor(contestRef, userId);
  const headingRef = useRef<HTMLDivElement>(null);
  const focusHeading = (): void => {
    const row = headingRef.current;
    (row?.querySelector("button") ?? row?.querySelector("h1"))?.focus();
  };
  const ask = useAskModal({ contestRef, look: "page" }, focusHeading);
  const shouldShowDraft = draft.unresolved !== undefined && !ask.isSending;
  const { canCompare } = useSettledDraft({
    draft,
    draftKey,
    ...props,
    isSending: ask.isSending,
    isFormOpen: ask.isOpen,
    failedAt: failure === undefined ? undefined : props.errorUpdatedAt,
    refresh: onRetry,
  });
  const hasResolved = async (action: "clear" | "resume"): Promise<boolean> => {
    const owner = { ref: contestRef, userId, epoch: app.getLogoutEpoch(contestRef) };
    return await didResolve(app, { draft, draftKey, owner }, action);
  };
  const restoreFocusRef = useRef(false);
  useLayoutEffect(() => {
    if (!restoreFocusRef.current) {
      return;
    }

    restoreFocusRef.current = false;
    focusHeading();
  }, [shouldShowDraft]);
  const refreshFailure =
    failure === undefined ? null : (
      <RefreshFailure error={failure.error} inline={shouldShowDraft} onRetry={onRetry} />
    );
  const savedDraft = draft.body.trim() !== "" && <SavedDraftButton onOpen={ask.open} />;
  return (
    <>
      <div
        className="mb-6 flex min-h-10 flex-wrap items-center justify-between gap-3"
        data-toasts-below=""
        ref={headingRef}
      >
        <h1 className="m-0 text-headline font-bold tracking-[-0.01em] text-ink" tabIndex={-1}>
          {heading}
        </h1>
        {!shouldShowDraft && (ask.trigger ?? savedDraft)}
      </div>
      {ask.modal}
      {shouldShowDraft ? (
        <UnverifiedQuestion
          draft={draft}
          failure={refreshFailure}
          onClear={async () => {
            restoreFocusRef.current = true;
            restoreFocusRef.current = await hasResolved("clear");
          }}
          onResume={async () => {
            if (await hasResolved("resume")) {
              ask.open();
            }
          }}
          problem={problems?.find(({ id }) => id === draft.problemId)}
          ready={canCompare}
        />
      ) : (
        refreshFailure
      )}
    </>
  );
};

const LoadedQuestions = (props: LoadedProps): JSX.Element => {
  const m = useMessages();
  const { contestRef, list, userId } = props;
  const { data: status } = useContestStatusQuery(contestRef);
  const newIds = useNewIds(list);
  const texts = useQuestionTexts(contestRef, userId, list);
  // The first texts come together. Later messages join once they are readable, without a skeleton.
  const [hasOpened, setHasOpened] = useState(false);
  if (!hasOpened) {
    if (texts.loading.size > 0 && texts.loading.size === list.messages.length) {
      return <QuestionsSkeleton />;
    }
    setHasOpened(true);
  }
  const readable = list.messages.filter(({ id }) => !texts.loading.has(id));
  const threads = buildThreads(withTexts(readable, texts.texts));
  return (
    <main className={`${LAYOUT_PAGE} pt-10 pb-24 sm:pt-14`}>
      <QuestionsHeader {...props} problems={status?.problems} texts={texts} />
      {threads.length === 0 ? (
        <EmptyQuestions title={m.noQuestions} />
      ) : (
        <div className="border-t border-rule">
          {threads.map((thread) => (
            <QuestionThread
              failures={texts.failures}
              key={thread.head.id}
              newIds={newIds}
              problems={status?.problems ?? []}
              thread={thread}
            />
          ))}
        </div>
      )}
    </main>
  );
};

const QuestionsBody = ({
  contestRef,
  userId,
}: {
  readonly contestRef: ContestRef;
  readonly userId: string;
}): JSX.Element => {
  const m = useMessages();
  const [openedAt] = useState(Date.now);
  const isAvailable = useCapabilities(contestRef)?.clars === true;
  const query = useClarsQuery(contestRef);
  // The first full status read finds out whether the contest has this section.
  const status = useContestStatusQuery(contestRef);
  const discoveryFailure = useRetainedFailure(status);
  useDocumentTitle(query.data === undefined ? m.questions : questionsLabel(query.data, m));
  const failure = useRetainedFailure(query);

  if (!isAvailable) {
    if (discoveryFailure !== undefined) {
      return (
        <PageQueryError
          error={discoveryFailure.error}
          isRetrying={status.isFetching}
          onRetry={async () => await status.refetch()}
        />
      );
    }
    return status.isPending ? (
      <QuestionsSkeleton />
    ) : (
      <main className={LAYOUT_PAGE}>
        <EmptyQuestions title={m.disabled} />
      </main>
    );
  }
  if (failure !== undefined && query.data === undefined) {
    return (
      <PageQueryError
        error={failure.error}
        isRetrying={query.isFetching}
        onRetry={async () => await query.refetch()}
      />
    );
  }
  return query.data === undefined ? (
    <QuestionsSkeleton />
  ) : (
    <LoadedQuestions
      contestRef={contestRef}
      errorUpdatedAt={query.errorUpdatedAt}
      failure={failure}
      isFetching={query.isFetching}
      list={query.data}
      onRetry={query.refetch}
      openedAt={openedAt}
      startedAt={query.data.startedAt}
      userId={userId}
    />
  );
};

const QuestionsScreen = ({ contestRef }: { readonly contestRef: ContestRef }): JSX.Element => {
  const userId = useSessionUser(contestRef)?.id;
  return userId === undefined ? (
    <QuestionsSkeleton />
  ) : (
    <QuestionsBody
      contestRef={contestRef}
      key={questionDraftKey(contestRef, userId)}
      userId={userId}
    />
  );
};

/** Own questions with the jury's answers, and the jury's announcements. */
export const QuestionsView = ({ contestId: contestIdProp }: QuestionsViewProps): JSX.Element => {
  const m = useMessages();
  const { contestId, contestRef } = useContestRoute(contestIdProp);

  useDocumentTitle(contestId === undefined ? m.notFound : undefined);

  if (contestId === undefined || contestRef === undefined) {
    return <NotFoundView title={m.noContest} />;
  }
  return (
    <ContestSessionGate contestRef={contestRef} fallback={<QuestionsSkeleton />}>
      <QuestionsScreen contestRef={contestRef} />
    </ContestSessionGate>
  );
};
const useDraftFor = (ref: ContestRef, userId: string) => {
  const draftKey = questionDraftKey(ref, userId);
  return { draftKey, draft: useQuestionDraft(draftKey) };
};
