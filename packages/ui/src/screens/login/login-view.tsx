import { type JSX, type SyntheticEvent, useEffect, useLayoutEffect, useRef, useState } from "react";

import type { ContestRef } from "@better-judge/contract";

import {
  useContestApp,
  useContestMutation,
  useRouterAdapter,
} from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";
import { contestHref } from "../../router/paths.ts";
import { formatInlineError } from "../parts/error-view.ts";
import {
  parseManualContestInput,
  readSearchParams,
  sanitizeNextPath,
} from "../parts/route-params.ts";
import { LoginFormBody } from "./login-form.tsx";

export type LoginViewProps = {
  readonly contestId?: string;
  readonly initialLogin?: string;
  readonly onSuccess?: (contestId: string) => void;
};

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
    } catch {
      return contestHref.runs(basePath, ref.contestId);
    }
  }
  return contestHref.runs(basePath, ref.contestId);
};

const validateLoginInputs = (
  contestId: string | undefined,
  login: string,
  password: string,
): null | string => {
  if (contestId === undefined) {
    return "Укажи номер контеста или ссылку на него";
  }
  return login.length === 0 || password.length === 0 ? "Введи логин и пароль" : null;
};

const useLoginMutation = (nextTarget: null | string, onSuccess?: (contestId: string) => void) => {
  type LoginMutationVars = {
    readonly ref: ContestRef;
    readonly login: string;
    readonly password: string;
  };
  const app = useContestApp();
  const router = useRouterAdapter();
  const navigate = router.useNavigate();

  return useContestMutation({
    mutationFn: async (vars: LoginMutationVars) => {
      await app.login(vars.ref, { login: vars.login, password: vars.password });
      return vars.ref;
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
};

const useLoginForm = (
  initialLogin: string,
  fixedContestId: string | undefined,
  mutation: ReturnType<typeof useLoginMutation>,
) => {
  const app = useContestApp();
  const [manualContest, setManualContest] = useState("");
  const [login, setLogin] = useState(initialLogin);
  const [hasPassword, setHasPassword] = useState(false);
  const [validationError, setValidationError] = useState<null | string>(null);
  const loginRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    const input = passwordRef.current;
    return () => {
      if (input !== null) {
        input.value = "";
      }
    };
  }, []);

  const resolvedContestId = fixedContestId ?? parseManualContestInput(manualContest) ?? undefined;
  const isBusy = mutation.isPending;
  const errorText =
    validationError ?? (mutation.isError ? formatInlineError(mutation.error) : undefined);

  const resetErrors = (): void => {
    setValidationError(null);
    if (mutation.isError) {
      mutation.reset();
    }
  };

  const handleSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (isBusy) {
      return;
    }
    const liveLogin = (loginRef.current?.value ?? login).trim();
    const livePassword = passwordRef.current?.value ?? "";
    const problem = validateLoginInputs(resolvedContestId, liveLogin, livePassword);
    if (problem !== null || resolvedContestId === undefined) {
      setValidationError(problem);
      return;
    }
    setValidationError(null);
    event.currentTarget.reset();
    setHasPassword(false);
    mutation.mutate({
      ref: { instance: app.instance, contestId: resolvedContestId },
      login: liveLogin,
      password: livePassword,
    });
  };

  return {
    canSubmit: !isBusy && resolvedContestId !== undefined && login.trim().length > 0 && hasPassword,
    errorText,
    handleSubmit,
    isBusy,
    login,
    loginRef,
    manualContest,
    passwordRef,
    resetErrors,
    setHasPassword,
    setLogin,
    setManualContest,
  };
};

/** Provider-agnostic login screen; keeps password uncontrolled in DOM and clears it on submit/unmount. */
export const LoginView = ({
  contestId: contestIdProp,
  initialLogin = "",
  onSuccess,
}: LoginViewProps): JSX.Element => {
  const app = useContestApp();
  const router = useRouterAdapter();
  const searchParams = readSearchParams(router.useLocation().search);
  const fixedContestId = [contestIdProp, searchParams.get("contestId"), app.defaultContestId]
    .map((value) => value?.trim())
    .find((value) => value !== undefined && value.length > 0);
  const nextTarget = sanitizeNextPath(searchParams.get("next"), router.basePath);

  useEffect(() => {
    document.title = "Вход в Better Judge";
  }, []);

  const form = useLoginForm(initialLogin, fixedContestId, useLoginMutation(nextTarget, onSuccess));

  return (
    <main className="flex flex-1 items-center px-4 pt-8 pb-24 sm:px-6 sm:pb-32">
      <LoginFormBody
        canSubmit={form.canSubmit}
        isBusy={form.isBusy}
        login={form.login}
        loginRef={form.loginRef}
        manualContest={form.manualContest}
        onLoginChange={(value) => {
          form.setLogin(value);
          form.resetErrors();
        }}
        onManualContestChange={(value) => {
          form.setManualContest(value);
          form.resetErrors();
        }}
        onPasswordPresenceChange={(hasValue) => {
          form.setHasPassword(hasValue);
          form.resetErrors();
        }}
        onSubmit={form.handleSubmit}
        passwordRef={form.passwordRef}
        {...(form.errorText !== undefined && { errorText: form.errorText })}
        {...(fixedContestId !== undefined && { fixedContestId })}
      />
    </main>
  );
};
