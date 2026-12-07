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
  readonly mutation: UseMutationResult<ContestRef, Error, ContestRef>;
  /** Arms the next sign-in request with these credentials; the request takes them exactly once. */
  readonly submit: (ref: ContestRef, credentials: Credentials) => void;
};

/**
Sign-in request and the redirect that follows it.

The password is handed over exactly once, when the request really leaves, and never becomes
mutation variables: the mutation cache keeps those after the form is gone. A sign-in paused
offline resumes later as well; by then the handover slot is empty and nothing is sent.
*/
export const useLoginAction = (
  nextTarget: null | string,
  onSuccess?: (contestId: string) => void,
): LoginAction => {
  const credentialsRef = useRef<Credentials | null>(null);
  const app = useContestApp();
  const router = useRouterAdapter();
  const navigate = router.useNavigate();

  // A password nobody has used is dropped together with the form.
  useEffect(() => {
    return () => {
      credentialsRef.current = null;
    };
  }, []);

  const mutation = useContestMutation<ContestRef, Error, ContestRef>({
    mutationFn: async (ref) => {
      const credentials = credentialsRef.current;
      credentialsRef.current = null;
      if (credentials === null) {
        throw new Error("Login credentials are no longer available");
      }
      const user = await app.login(ref, credentials);
      // Offered once the judge accepted this request's password, not when the form was submitted.
      void persistCredentials({
        credentials: app.credentials,
        logger: app.logger,
        login: user.login,
        password: credentials.password,
        ref,
      });
      return ref;
    },
    onSuccess: async (ref) => {
      if (onSuccess !== undefined) {
        onSuccess(ref.contestId);
        return;
      }
      const target = await resolvePostLoginHref({
        app,
        ref,
        basePath: router.basePath,
        nextTarget,
      });
      void navigate(target, { replace: true });
    },
  });

  const { mutate } = mutation;
  const submit = useCallback(
    (ref: ContestRef, credentials: Credentials): void => {
      credentialsRef.current = credentials;
      mutate(ref);
    },
    [mutate],
  );

  return { mutation, submit };
};
