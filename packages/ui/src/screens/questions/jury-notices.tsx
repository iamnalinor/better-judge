import { useEffect } from "react";

import type {
  ClarificationList,
  ClarificationSummary,
  ContestRef,
  ProblemSummary,
} from "@better-judge/contract";

import type { ContestApp } from "../../app/create-contest-app.ts";
import type { ToastInput } from "../../app/toast-store.ts";

import {
  useCapabilities,
  useContestApp,
  useRouterAdapter,
  useSessionUser,
} from "../../app/contest-app-provider.tsx";
import { contestHref } from "../../router/paths.ts";
import { useClarsQuery } from "../parts/clars-query.ts";
import { formatInlineError } from "../parts/error-view.ts";
import { plural } from "../parts/format.ts";
import { useContestStatusQuery } from "../parts/session-queries.ts";
import { activeNoticeScope, dismissNotices, noticeKey, useNoticeScope } from "./notice-scope.ts";
import { compareAge } from "./threads.ts";

const isAnswer = (message: ClarificationSummary, { messages }: ClarificationList): boolean =>
  messages.some(
    (question) =>
      question.kind === "question" &&
      question.isAnswered &&
      compareAge(message, question) > 0 &&
      question.subject === message.subject &&
      question.problemId === message.problemId,
  );

/** The list has no text, and reading it would mark the message as read. */
const describeMessage = (
  message: ClarificationSummary,
  list: ClarificationList,
  problems: readonly ProblemSummary[],
): ToastInput => {
  const other = message.kind === "announcement" ? "Объявление жюри" : "Сообщение от жюри";
  const problem = problems.find(({ id }) => id === message.problemId);
  const detail = [problem?.shortName, message.subject].filter(Boolean).join(". ");
  return {
    title: isAnswer(message, list) ? "Жюри ответило на вопрос" : other,
    ...(detail !== "" && { detail }),
  };
};

const describeMany = (count: number): ToastInput => ({
  title: "Жюри написало",
  detail: `${String(count)} ${plural(count, ["новое сообщение", "новых сообщения", "новых сообщений"])}`,
});

/**
Unread messages that came since the first list of this page. What was unread before that can be a
year old, so only the mark on the tab tells about it.
*/
const addedSince = (
  noticed: ReadonlySet<string> | undefined,
  { messages }: ClarificationList,
): readonly ClarificationSummary[] =>
  noticed === undefined ? [] : messages.filter(({ id, isUnread }) => isUnread && !noticed.has(id));

const unreadIds = ({ messages }: ClarificationList): readonly string[] =>
  messages.filter(({ isUnread }) => isUnread).map(({ id }) => id);

const describeAdded = (
  added: readonly ClarificationSummary[],
  list: ClarificationList,
  problems: readonly ProblemSummary[],
): ToastInput | undefined => {
  const [message] = added;
  if (message === undefined) {
    return undefined;
  }
  return added.length === 1 ? describeMessage(message, list, problems) : describeMany(added.length);
};

/** The page with questions shows the reason, lets copy it and repeats the request. */
const describeFailure = (error: unknown): ToastInput => ({
  title: "Сообщения жюри не загрузились",
  detail: formatInlineError(error),
});

type Watched = {
  readonly key: string;
  readonly list: ClarificationList | undefined;
  readonly problems: readonly ProblemSummary[] | undefined;
  /** Why there is no list, while the contest has the section. */
  readonly failure: undefined | { readonly error: unknown };
};

/** Marks everything in the state as noticed and returns what is worth telling. */
const takeNotice = (app: ContestApp, { failure, key, list, problems }: Watched) => {
  const scope = activeNoticeScope(app);
  if (scope?.key !== key) {
    return;
  }
  if (list === undefined) {
    // A failure of the first list would look like a contest without questions.
    const isNew = failure !== undefined && !scope.hasFailed;
    scope.hasFailed ||= isNew;
    return isNew ? describeFailure(failure.error) : undefined;
  }
  if (scope.hasFailed) {
    scope.hasFailed = false;
    dismissNotices(app, scope);
  }
  const added = addedSince(scope.noticed, list);
  scope.noticed = new Set([...(scope.noticed ?? []), ...unreadIds(list)]);
  return describeAdded(added, list, problems ?? []);
};

/** Watches the jury's messages on every contest screen and tells about new ones. */
export const JuryNotices = ({ contestRef }: { readonly contestRef: ContestRef }): null => {
  const app = useContestApp();
  const router = useRouterAdapter();
  const navigate = router.useNavigate();
  const { pathname } = router.useLocation();
  const userId = useSessionUser(contestRef)?.id ?? "";
  const isAvailable = useCapabilities(contestRef)?.clars === true;
  const { data: list, error } = useClarsQuery(contestRef, { poll: true });
  const problems = useContestStatusQuery(contestRef).data?.problems;
  const href = contestHref.questions(router.basePath, contestRef.contestId);
  const isOpen = pathname === href;
  const key = noticeKey(app, contestRef, userId);
  useNoticeScope(app, { key, ref: contestRef, epoch: app.getLogoutEpoch(contestRef) });

  useEffect(() => {
    const failure = isAvailable && error !== null ? { error } : undefined;
    const notice = takeNotice(app, { failure, key, list, problems });
    const scope = activeNoticeScope(app);
    if (scope === undefined) {
      return;
    }
    if (isOpen) {
      dismissNotices(app, scope);
      return;
    }
    if (notice === undefined) {
      return;
    }
    const toast = app.toasts.push({
      ...notice,
      durationMs: 0,
      onOpen: () => {
        void navigate(href);
      },
    });
    scope.toasts.add(toast);
  }, [app, error, href, isAvailable, isOpen, key, list, navigate, problems]);

  return null;
};
