import type { UseMutationResult } from "@tanstack/react-query";

import { useCallback, useEffect, useRef } from "react";

import type { ContestRef, Credentials } from "@better-judge/contract";

import {
  useContestApp,
  useContestMutation,
  useRouterAdapter,
} from "../../app/contest-app-provider.tsx";
import { persistCredentials } from "../../app/persist-credentials.ts";
import { contestQueryKeys } from "../../app/query-keys.ts";
import { projectErrorForLog } from "../../app/safe-error.ts";
import { contestHref } from "../../router/paths.ts";

type PostLoginTargetInput = {
  readonly app: ReturnType<typeof useContestApp>;
  readonly ref: ContestRef;
  readonly basePath: string;
  readonly nextTarget: null | string;
};

const resolvePostLoginHref = async ({
  app,
  basePath,
  nextTarget,
  ref,
}: PostLoginTargetInput): Promise<string> => {
  if (nextTarget !== null) {
    return nextTarget;
  }
  const user = app.getSessionUser(ref);
  if (user !== undefined) {
    try {
      const status = await app.runWithSession(
        ref,
        async (session, sig) => await session.status(sig),
        { retryOnSessionExpired: true },
      );
      app.queryClient.setQueryData(contestQueryKeys.status(ref, user.id), status);
      const firstProblem = status.problems[0];
      if (firstProblem !== undefined) {
        return contestHref.problem(basePath, ref.contestId, firstProblem.id);
      }
    } catch (error) {
      // The destination screens request the same status and show the failure there.
      app.logger.warn("Contest status after login failed", { error: projectErrorForLog(error) });
      return contestHref.runs(basePath, ref.contestId);
    }
  }
  return contestHref.runs(basePath, ref.contestId);
};

export type LoginAction = {
  readonly mutation: UseMutationResult<unknown, Error, number>;
  /** Credentials are handed off once and never passed through the mutation cache. */
  readonly submit: (credentials: Credentials, isSaved?: boolean) => void;
  readonly cancel: () => void;
};

const useContestSignIn = (
  contestId: string | undefined,
  nextTarget: null | string,
  onSuccess?: (contestId: string) => void,
) => {
  const app = useContestApp();
  const router = useRouterAdapter();
  const navigate = router.useNavigate();
  return async ({
    credentials,
    isSaved,
    signal,
  }: {
    readonly credentials: Credentials;
    readonly isSaved: boolean;
    readonly signal: AbortSignal;
  }) => {
    if (contestId === undefined) {
      await app.account?.login(credentials, signal);
      const user = app.account?.getUser();
      // Acceptance unmounts the form and aborts its controller before this continuation.
      if (!isSaved && user !== undefined) {
        void persistCredentials({
          credentials: app.credentials,
          logger: app.logger,
          login: user.login,
          password: credentials.password,
        });
      }
      return;
    }
    const ref = { instance: app.instance, contestId };
    const user = await app.login(ref, credentials, signal);
    void persistCredentials({
      credentials: app.credentials,
      logger: app.logger,
      login: user.login,
      password: credentials.password,
      ref,
    });
    if (onSuccess !== undefined) {
      onSuccess(contestId);
      return;
    }
    const target = await resolvePostLoginHref({ app, ref, basePath: router.basePath, nextTarget });
    if (!signal.aborted) {
      void navigate(target, { replace: true });
    }
  };
};

export const useLoginAction = (
  contestId: string | undefined,
  nextTarget: null | string,
  onSuccess?: (contestId: string) => void,
): LoginAction => {
  type SignInAttempt = {
    readonly id: number;
    credentials?: Credentials;
    readonly isSaved: boolean;
    readonly controller: AbortController;
  };
  const requestRef = useRef<null | SignInAttempt>(null);
  const sequenceRef = useRef(0);
  const signIn = useContestSignIn(contestId, nextTarget, onSuccess);

  const cancel = useCallback(() => {
    requestRef.current?.controller.abort();
    requestRef.current = null;
  }, []);
  useEffect(() => cancel, [cancel]);

  const mutation = useContestMutation<unknown, Error, number>({
    mutationFn: async (id) => {
      const current = requestRef.current;
      if (current?.id !== id || current.credentials === undefined) {
        throw new DOMException("Sign-in cancelled", "AbortError");
      }
      const { credentials, controller, isSaved } = current;
      requestRef.current = { id, controller, isSaved };
      await signIn({ credentials, isSaved, signal: controller.signal });
    },
  });
  const { mutate, reset } = mutation;
  const submit = useCallback(
    (credentials: Credentials, isSaved = false): void => {
      cancel();
      const id = ++sequenceRef.current;
      requestRef.current = { id, credentials, isSaved, controller: new AbortController() };
      mutate(id);
    },
    [cancel, mutate],
  );

  return {
    mutation,
    submit,
    cancel: () => {
      cancel();
      reset();
    },
  };
};
