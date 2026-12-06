import {
  type JSX,
  type RefObject,
  type SyntheticEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import type { ContestRef } from "@better-judge/contract";

import {
  useContestApp,
  useContestMutation,
  useRouterAdapter,
} from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";
import { Button } from "../../kit/primitives/button.tsx";
import { Field, PasswordInput, TextInput } from "../../kit/primitives/field.tsx";
import { contestHref } from "../../router/paths.ts";
import { formatInlineError } from "../parts/error-view.ts";
import {
  parseManualContestInput,
  readSearchParams,
  sanitizeNextPath,
} from "../parts/route-params.ts";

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

type LoginFormBodyProps = {
  readonly canSubmit: boolean;
  readonly errorText?: string;
  readonly fixedContestId?: string;
  readonly isBusy: boolean;
  readonly login: string;
  readonly loginRef: RefObject<HTMLInputElement | null>;
  readonly manualContest: string;
  readonly onLoginChange: (value: string) => void;
  readonly onManualContestChange: (value: string) => void;
  readonly onPasswordPresenceChange: (hasValue: boolean) => void;
  readonly onSubmit: (event: SyntheticEvent<HTMLFormElement>) => void;
  readonly passwordRef: RefObject<HTMLInputElement | null>;
};

const ContestIdField = ({
  id,
  isBusy,
  onChange,
  value,
}: {
  readonly id: string;
  readonly isBusy: boolean;
  readonly value: string;
  readonly onChange: (value: string) => void;
}): JSX.Element => (
  <Field hint="Например, 2401 или ссылка с параметром contest_id" id={id} label="Контест">
    <TextInput
      autoCapitalize="off"
      disabled={isBusy}
      id={id}
      name="contestId"
      onChange={(event) => {
        onChange(event.target.value);
      }}
      placeholder="Номер контеста или ссылка"
      spellCheck={false}
      value={value}
    />
  </Field>
);

const LoginFormBody = ({
  canSubmit,
  errorText,
  fixedContestId,
  isBusy,
  login,
  loginRef,
  manualContest,
  onLoginChange,
  onManualContestChange,
  onPasswordPresenceChange,
  onSubmit,
  passwordRef,
}: LoginFormBodyProps): JSX.Element => {
  const formId = useId();
  const errorId = `${formId}-error`;
  const hasError = errorText !== undefined && errorText.length > 0;

  return (
    <form
      autoComplete="on"
      className="mx-auto flex w-full max-w-[380px] flex-col gap-5"
      onSubmit={onSubmit}
    >
      <h1 className="m-0 mb-2 text-headline font-bold tracking-[-0.01em] text-ink">
        Вход в <span className="text-thm">Better Judge</span>
      </h1>
      {fixedContestId === undefined && (
        <ContestIdField
          id={`${formId}-contest`}
          isBusy={isBusy}
          onChange={onManualContestChange}
          value={manualContest}
        />
      )}
      <Field id={`${formId}-login`} label="Логин">
        <TextInput
          autoCapitalize="off"
          autoComplete="username"
          disabled={isBusy}
          id={`${formId}-login`}
          invalid={hasError}
          name="username"
          onChange={(event) => {
            onLoginChange(event.target.value);
          }}
          ref={loginRef}
          spellCheck={false}
          value={login}
        />
      </Field>
      <Field
        errorId={errorId}
        id={`${formId}-password`}
        label="Пароль"
        {...(hasError && { error: errorText })}
      >
        <PasswordInput
          aria-describedby={hasError ? errorId : undefined}
          autoComplete="current-password"
          disabled={isBusy}
          id={`${formId}-password`}
          invalid={hasError}
          name="password"
          onChange={(event) => {
            onPasswordPresenceChange(event.target.value.length > 0);
          }}
          ref={passwordRef}
        />
      </Field>
      <Button
        className="mt-1 w-full"
        disabled={!canSubmit}
        loading={isBusy}
        size="lg"
        type="submit"
        variant="primary"
      >
        {isBusy ? "Входим" : "Войти"}
      </Button>
      <p className="m-0 mt-1 text-subhead text-muted">
        Мы не храним, не собираем и не имеем доступа к твоим данным, в том числе паролям и решениям.
      </p>
    </form>
  );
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

/** Provider-agnostic login screen; keeps password uncontrolled in DOM and clears it on submit/unmount. */
export const LoginView = ({
  contestId: contestIdProp,
  initialLogin = "",
  onSuccess,
}: LoginViewProps): JSX.Element => {
  const app = useContestApp();
  const router = useRouterAdapter();
  const searchParams = readSearchParams(router.useLocation().search);
  const fixedContestId = contestIdProp ?? searchParams.get("contestId") ?? app.defaultContestId;
  const nextTarget = sanitizeNextPath(searchParams.get("next"), router.basePath);

  const [manualContest, setManualContest] = useState("");
  const [login, setLogin] = useState(initialLogin);
  const [hasPassword, setHasPassword] = useState(false);
  const [validationError, setValidationError] = useState<null | string>(null);
  const loginRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const mutation = useLoginMutation(nextTarget, onSuccess);

  useLayoutEffect(() => {
    const input = passwordRef.current;
    return () => {
      if (input !== null) {
        input.value = "";
      }
    };
  }, []);

  useEffect(() => {
    document.title = "Вход в Better Judge";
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
    if (passwordRef.current !== null) {
      passwordRef.current.value = "";
    }
    setHasPassword(false);
    mutation.mutate({
      ref: { instance: app.instance, contestId: resolvedContestId },
      login: liveLogin,
      password: livePassword,
    });
  };

  return (
    <main className="flex flex-1 items-center px-4 pt-8 pb-24 sm:px-6 sm:pb-32">
      <LoginFormBody
        canSubmit={
          !isBusy && resolvedContestId !== undefined && login.trim().length > 0 && hasPassword
        }
        isBusy={isBusy}
        login={login}
        loginRef={loginRef}
        manualContest={manualContest}
        onLoginChange={(value) => {
          setLogin(value);
          resetErrors();
        }}
        onManualContestChange={(value) => {
          setManualContest(value);
          resetErrors();
        }}
        onPasswordPresenceChange={(hasValue) => {
          setHasPassword(hasValue);
          resetErrors();
        }}
        onSubmit={handleSubmit}
        passwordRef={passwordRef}
        {...(errorText !== undefined && { errorText })}
        {...(fixedContestId !== undefined && { fixedContestId })}
      />
    </main>
  );
};
