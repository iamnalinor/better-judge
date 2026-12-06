import {
  type JSX,
  type RefObject,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { ContestRef, Credentials } from "@better-judge/contract";

import type { ContestApp } from "../../app/create-contest-app.ts";
import {
  useContestApp,
  useContestMutation,
  useRouterAdapter,
} from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";
import { projectErrorForLog } from "../../app/safe-error.ts";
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
    } catch (error) {
      // The destination screens request the same status and show the failure there.
      app.logger.warn("Contest status after login failed", { error: projectErrorForLog(error) });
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

/** Offers the typed password to the password manager; a refusal never affects the signed-in state. */
const persistCredentials = async (
  app: ContestApp,
  input: { readonly ref: ContestRef; readonly login: string; readonly password: string },
): Promise<void> => {
  if (app.credentials === undefined) {
    return;
  }
  try {
    await app.credentials.store({ login: input.login, password: input.password });
  } catch (error) {
    app.logger.warn("Credential store failed", {
      contestId: input.ref.contestId,
      error: projectErrorForLog(error),
    });
  }
};

const useLoginAction = (nextTarget: null | string, onSuccess?: (contestId: string) => void) => {
  // Credentials never become mutation variables: the mutation cache keeps those after unmounting.
  const credentialsRef = useRef<Credentials | null>(null);
  const app = useContestApp();
  const router = useRouterAdapter();
  const navigate = router.useNavigate();

  const mutation = useContestMutation<ContestRef, Error, ContestRef>({
    mutationFn: async (ref) => {
      const credentials = credentialsRef.current;
      if (credentials === null) {
        throw new Error("Login credentials were not provided");
      }
      const user = await app.login(ref, credentials);
      void persistCredentials(app, { ref, login: user.login, password: credentials.password });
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
    onSettled: () => {
      credentialsRef.current = null;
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

type LoginAction = ReturnType<typeof useLoginAction>;

type LoginFields = {
  readonly loginRef: RefObject<HTMLInputElement | null>;
  readonly passwordRef: RefObject<HTMLInputElement | null>;
  readonly setHasPassword: (hasValue: boolean) => void;
  readonly setLogin: (value: string) => void;
};

/** Reads both fields from the DOM: a password manager fills them without an event React can observe. */
const syncFieldsFromDom = ({
  loginRef,
  passwordRef,
  setHasPassword,
  setLogin,
}: LoginFields): void => {
  const liveLogin = loginRef.current?.value;
  if (liveLogin !== undefined) {
    setLogin(liveLogin);
  }
  setHasPassword((passwordRef.current?.value.length ?? 0) > 0);
};

/** The password lives in the DOM only; it is wiped when the screen goes away. */
const usePasswordCleanup = (passwordRef: RefObject<HTMLInputElement | null>): void => {
  useLayoutEffect(() => {
    const input = passwordRef.current;
    return () => {
      if (input !== null) {
        input.value = "";
      }
    };
  }, [passwordRef]);
};

const AUTOFILL_SYNC_INTERVAL_MS = 200;

/**
Not every browser announces a password manager's fill with an input event, so both fields are
read from the DOM until the form is complete; focus, input and Enter are covered as well.
*/
const useAutofillSync = (fields: LoginFields, isFilled: boolean): (() => void) => {
  const syncFields = useCallback((): void => {
    syncFieldsFromDom(fields);
  }, [fields]);

  useEffect(() => {
    if (isFilled) {
      return;
    }
    syncFields();
    const timer = globalThis.setInterval(syncFields, AUTOFILL_SYNC_INTERVAL_MS);
    return () => {
      globalThis.clearInterval(timer);
    };
  }, [isFilled, syncFields]);

  return syncFields;
};

type LoginSubmitInput = {
  readonly action: LoginAction;
  readonly fields: LoginFields;
  readonly resolvedContestId: string | undefined;
};

const useLoginSubmit = ({ action, fields, resolvedContestId }: LoginSubmitInput) => {
  const app = useContestApp();
  const { mutation, submit } = action;
  const { loginRef, passwordRef, setHasPassword, setLogin } = fields;
  const [validationError, setValidationError] = useState<null | string>(null);

  const resetErrors = (): void => {
    setValidationError(null);
    if (mutation.isError) {
      mutation.reset();
    }
  };

  const handleSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (mutation.isPending) {
      return;
    }
    // Both fields are read from the DOM: the browser may hold values React has not been told about.
    const credentials = {
      login: (loginRef.current?.value ?? "").trim(),
      password: passwordRef.current?.value ?? "",
    };
    const problem = validateLoginInputs(resolvedContestId, credentials.login, credentials.password);
    setValidationError(problem);
    if (problem !== null || resolvedContestId === undefined) {
      return;
    }
    event.currentTarget.reset();
    // The login stays for the next attempt; only the password is cleared.
    if (loginRef.current !== null) {
      loginRef.current.value = credentials.login;
    }
    setHasPassword(false);
    setLogin(credentials.login);
    submit({ instance: app.instance, contestId: resolvedContestId }, credentials);
  };

  return {
    errorText:
      validationError ?? (mutation.isError ? formatInlineError(mutation.error) : undefined),
    handleSubmit,
    resetErrors,
  };
};

const useLoginForm = (
  initialLogin: string,
  fixedContestId: string | undefined,
  action: LoginAction,
) => {
  const [manualContest, setManualContest] = useState("");
  const [login, setLogin] = useState(initialLogin);
  const [hasPassword, setHasPassword] = useState(false);
  const loginRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  usePasswordCleanup(passwordRef);

  const fields = useMemo<LoginFields>(
    () => ({ loginRef, passwordRef, setHasPassword, setLogin }),
    [loginRef, passwordRef, setHasPassword, setLogin],
  );
  const syncFields = useAutofillSync(fields, login.trim().length > 0 && hasPassword);
  const resolvedContestId = fixedContestId ?? parseManualContestInput(manualContest) ?? undefined;
  const submit = useLoginSubmit({ action, fields, resolvedContestId });

  const isBusy = action.mutation.isPending;

  return {
    canSubmit: !isBusy && resolvedContestId !== undefined && login.trim().length > 0 && hasPassword,
    isBusy,
    login,
    loginRef,
    manualContest,
    passwordRef,
    setHasPassword,
    setLogin,
    setManualContest,
    syncFields,
    ...submit,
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

  const form = useLoginForm(initialLogin, fixedContestId, useLoginAction(nextTarget, onSuccess));

  return (
    <main className="flex flex-1 items-center px-4 pt-8 pb-24 sm:px-6 sm:pb-32">
      <LoginFormBody
        canSubmit={form.canSubmit}
        isBusy={form.isBusy}
        login={initialLogin}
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
        onSyncFields={form.syncFields}
        passwordRef={form.passwordRef}
        {...(form.errorText !== undefined && { errorText: form.errorText })}
        {...(fixedContestId !== undefined && { fixedContestId })}
      />
    </main>
  );
};
