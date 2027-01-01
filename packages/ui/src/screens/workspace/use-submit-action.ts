import { skipToken, useIsMutating, useQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useMemo } from "react";

import {
  type ContestRef,
  isProviderError,
  providerError,
  providerFailureForUi,
  type RunId,
  type SubmitInput,
  type SubmitReceipt,
} from "@better-judge/contract";

import type { ContestApp } from "../../app/create-contest-app.ts";

import { useContestApp, useContestMutation } from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";
import { type Messages, useMessages } from "../../i18n/messages.ts";
import { describeUiError, type ErrorCopy } from "../parts/error-view.ts";
import { receiptKey } from "../parts/refresh-problem-result.ts";

type Feedback = "expired" | "sent" | null | { readonly error: unknown };

type SubmitAction = {
  readonly isJustSent: boolean;
  readonly isPending: boolean;
  readonly error: ErrorCopy | null;
  readonly reset: () => void;
  readonly send: (input: SubmitInput) => void;
};

type Submission = {
  readonly ref: ContestRef;
  readonly draftKey: string;
  readonly userId: string;
  readonly version: number;
  readonly input: SubmitInput;
};

const describeFeedback = (m: Messages, feedback: Feedback | undefined): ErrorCopy | null => {
  if (feedback === "expired") {
    return { title: m.notSubmittedTitle, description: m.submissionExpired };
  }
  return feedback === null || feedback === undefined || feedback === "sent"
    ? null
    : describeUiError(feedback.error, m);
};

// The draft key includes the instance path, contest, user and problem. Keep the
// contest prefix so logout clears the notice along with the other private data.
const submitKey = (ref: ContestRef, draftKey: string, version: number) =>
  [...contestQueryKeys.contestScope(ref), "submit", draftKey, version] as const;

const recordSuccess = (
  app: ContestApp,
  { ref, userId, input, version, draftKey }: Submission,
  receipt: SubmitReceipt,
): void => {
  const client = app.queryClient;
  if (app.getSessionVersion(ref) !== version) {
    return;
  }
  client.setQueryData<Feedback>(submitKey(ref, draftKey, version), "sent");
  client.setQueryData(
    receiptKey({ ref, userId, version: app.getLogoutEpoch(ref) }, receipt.runId),
    true,
  );
  void client.invalidateQueries({
    queryKey: contestQueryKeys.catalogPreview(ref, userId),
    exact: true,
  });
  for (const id of [undefined, input.problemId]) {
    void client.invalidateQueries({ queryKey: contestQueryKeys.runs(ref, userId, id) });
  }
};

const recordFailure = (
  app: ContestApp,
  { ref, draftKey, userId, version }: Submission,
  { error, hasExpired }: { readonly error: unknown; readonly hasExpired: boolean },
): void => {
  const current = app.getSessionVersion(ref);
  if (current === version) {
    app.queryClient.setQueryData(submitKey(ref, draftKey, version), {
      error: providerFailureForUi(error),
    });
  } else if (hasExpired && current > version && app.getSessionUser(ref)?.id === userId) {
    // The runner refreshes the session but never repeats a write. Carry only
    // this notice across the refresh, not the old request or its diagnostics.
    app.queryClient.setQueryData<Feedback>(submitKey(ref, draftKey, current), "expired");
  }
};

const submitOnce = async (app: ContestApp, request: Submission): Promise<SubmitReceipt> => {
  const { ref, userId, version, input } = request;
  // The first attempt can be deferred offline, even with retries disabled.
  if (app.getSessionUser(ref)?.id !== userId || app.getSessionVersion(ref) !== version) {
    throw providerError({ kind: "sessionExpired", retryable: false }, null);
  }

  let hasExpired = false;
  try {
    return await app.runWithSession(ref, async (active, signal) => {
      try {
        return await active.submit(input, signal);
      } catch (error) {
        hasExpired =
          isProviderError(error) &&
          error.kind === "sessionExpired" &&
          app.getSessionVersion(ref) === version;
        throw error;
      }
    });
  } catch (error) {
    recordFailure(app, request, { error, hasExpired });
    throw error;
  }
};

export const useSubmitAction = ({
  contestRef,
  draftKey,
  onSubmitted,
  userId,
}: {
  readonly contestRef: ContestRef;
  readonly draftKey: string;
  readonly userId: string | undefined;
  readonly onSubmitted: (runId: RunId) => void;
}): SubmitAction => {
  const m = useMessages();
  const app = useContestApp();
  const client = app.queryClient;
  const version = app.getSessionVersion(contestRef);
  const key = useMemo(
    () => submitKey(contestRef, draftKey, version),
    [contestRef, draftKey, version],
  );
  const isPending = useIsMutating({ mutationKey: key, exact: true }) > 0;
  const { data: feedback, dataUpdatedAt } = useQuery<Feedback>({
    queryKey: key,
    queryFn: skipToken,
    // Keep an unresolved outcome until dismissal, a new attempt or logout,
    // including when the participant spends a long time on another problem.
    gcTime: Infinity,
  });
  const { mutate, reset: detach } = useContestMutation<SubmitReceipt, Error, Submission>({
    mutationKey: key,
    mutationFn: async (request) => await submitOnce(app, request),
    onSuccess: (receipt, request) => {
      recordSuccess(app, request, receipt);
    },
  });

  // Only navigation belongs to the originating view. The mutation and its
  // feedback remain observable when the same problem is opened again.
  useLayoutEffect(() => detach, [app, draftKey, version, detach]);
  useEffect(() => {
    if (feedback !== "sent") {
      return;
    }
    const timer = setTimeout(
      () => {
        if (client.getQueryState(key)?.dataUpdatedAt === dataUpdatedAt) {
          client.setQueryData<Feedback>(key, null);
        }
      },
      Math.max(0, dataUpdatedAt + 1100 - Date.now()),
    );
    return () => {
      clearTimeout(timer);
    };
  }, [client, key, feedback, dataUpdatedAt]);

  const reset = (): void => {
    client.setQueryData<Feedback>(key, null);
  };
  return {
    isJustSent: feedback === "sent",
    isPending,
    error: describeFeedback(m, feedback),
    reset,
    send: (input) => {
      if (
        userId === undefined ||
        client.getQueryData<Feedback>(key) === "sent" ||
        client.isMutating({ mutationKey: key, exact: true }) > 0
      ) {
        return;
      }
      reset();
      mutate(
        { ref: contestRef, draftKey, userId, version, input },
        {
          onSuccess: (receipt) => {
            if (app.getSessionVersion(contestRef) === version) {
              onSubmitted(receipt.runId);
            }
          },
        },
      );
    },
  };
};
