import { useEffect, useLayoutEffect } from "react";

import {
  type ContestRef,
  providerError,
  type RunId,
  type SubmitInput,
  type SubmitReceipt,
} from "@better-judge/contract";

import { useContestApp, useContestMutation } from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";

type SubmitAction = {
  readonly isJustSent: boolean;
  readonly isPending: boolean;
  readonly error: Error | null;
  readonly reset: () => void;
  readonly send: (input: SubmitInput) => void;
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
  type Submission = {
    readonly ref: ContestRef;
    readonly userId: string;
    readonly version: number;
    readonly input: SubmitInput;
  };

  const app = useContestApp();
  const version = app.getSessionVersion(contestRef);
  const { error, isPending, isSuccess, mutate, reset } = useContestMutation<
    SubmitReceipt,
    Error,
    Submission
  >({
    mutationFn: async (request) => {
      // The first attempt can be deferred offline, even with retries disabled.
      if (
        app.getSessionUser(request.ref)?.id !== request.userId ||
        app.getSessionVersion(request.ref) !== request.version
      ) {
        throw providerError({ kind: "sessionExpired", retryable: false }, null);
      }
      return await app.runWithSession(
        request.ref,
        async (active, signal) => await active.submit(request.input, signal),
      );
    },
    onSuccess: (_, { ref, userId: owner, input }) => {
      for (const id of [undefined, input.problemId]) {
        void app.queryClient.invalidateQueries({ queryKey: contestQueryKeys.runs(ref, owner, id) });
      }
    },
  });

  // Detach the observer (including its per-click navigation) on context change.
  // Cache invalidation above still runs for a receipt that arrives after we leave.
  useLayoutEffect(() => reset, [app, draftKey, version, reset]);
  useEffect(() => {
    if (!isSuccess) {
      return;
    }
    const timer = setTimeout(reset, 1100);
    return () => {
      clearTimeout(timer);
    };
  }, [isSuccess, reset]);

  return {
    isJustSent: isSuccess,
    isPending,
    error,
    reset,
    send: (input) => {
      if (userId === undefined) {
        return;
      }
      mutate(
        { ref: contestRef, userId, version, input },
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
