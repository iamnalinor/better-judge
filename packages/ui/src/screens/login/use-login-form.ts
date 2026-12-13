import {
  type RefObject,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  type Credentials,
  type CredentialStore,
  isProviderError,
  type Logger,
} from "@better-judge/contract";

import type { LoginAction } from "./use-login-action.ts";

import { useContestApp } from "../../app/contest-app-provider.tsx";
import { loginErrorMessage, projectProviderError } from "../../app/safe-error.ts";
import { formatInlineError } from "../parts/error-view.ts";

type LoginFields = {
  readonly loginRef: RefObject<HTMLInputElement | null>;
  readonly passwordRef: RefObject<HTMLInputElement | null>;
  readonly setHasPassword: (hasValue: boolean) => void;
  readonly setHasLogin: (hasValue: boolean) => void;
};

const isAutofilled = (input: HTMLInputElement | null): boolean =>
  input?.matches(":is(:autofill, :-webkit-autofill)") === true;

/** Native autofill can mark the field before the browser exposes its value. */
const syncFieldsFromDom = ({
  loginRef,
  passwordRef,
  setHasLogin,
  setHasPassword,
}: LoginFields): void => {
  const login = loginRef.current;
  const password = passwordRef.current;
  setHasLogin((login?.value.trim().length ?? 0) > 0 || isAutofilled(login));
  setHasPassword((password?.value.length ?? 0) > 0 || isAutofilled(password));
};

/** A StrictMode effect replay leaves the field attached. Clear it after the actual removal. */
const usePasswordCleanup = (passwordRef: RefObject<HTMLInputElement | null>): void => {
  useEffect(() => {
    const input = passwordRef.current;
    return () => {
      if (input !== null && !input.isConnected) {
        input.value = "";
      }
    };
  }, [passwordRef]);
};

const useAutofillSync = (fields: LoginFields): (() => void) => {
  const syncFields = useCallback((): void => {
    syncFieldsFromDom(fields);
  }, [fields]);

  useEffect(() => {
    syncFields();
    // Early autofill can happen before the browser dispatches events to React.
    const early = globalThis.setTimeout(syncFields, 120);
    const late = globalThis.setTimeout(syncFields, 500);
    return () => {
      globalThis.clearTimeout(early);
      globalThis.clearTimeout(late);
    };
  }, [syncFields]);

  return syncFields;
};

const describeSubmitError = (error: unknown): string => {
  const safe = isProviderError(error) ? projectProviderError(error) : undefined;
  return formatInlineError(error, loginErrorMessage(safe));
};

const resetPassword = ({
  passwordRef,
  setHasPassword,
}: Pick<LoginFields, "passwordRef" | "setHasPassword">): void => {
  const input = passwordRef.current;
  if (input !== null) {
    input.value = "";
  }
  setHasPassword(false);
};

type LoginSubmitInput = {
  readonly action: LoginAction;
  readonly fields: LoginFields;
  readonly shouldClearPassword: boolean;
};

const useLoginSubmit = ({ action, fields, shouldClearPassword }: LoginSubmitInput) => {
  const { mutation, submit } = action;
  const { loginRef, passwordRef, setHasLogin } = fields;
  const [validationError, setValidationError] = useState<null | string>(null);
  const wasCancelled =
    mutation.error instanceof DOMException && mutation.error.name === "AbortError";

  const submitError = !wasCancelled && mutation.isError ? mutation.error : undefined;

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
    const credentials: Credentials = {
      login: (loginRef.current?.value ?? "").trim(),
      password: passwordRef.current?.value ?? "",
    };
    if (credentials.login.length === 0 || credentials.password.length === 0) {
      setValidationError("Введи логин и пароль");
      return;
    }
    if (loginRef.current !== null) {
      loginRef.current.value = credentials.login;
    }
    setHasLogin(true);
    if (shouldClearPassword) {
      resetPassword(fields);
    }
    submit(credentials);
  };

  return {
    canCopyError: validationError === null && submitError !== undefined,
    errorText:
      validationError ?? (submitError === undefined ? undefined : describeSubmitError(submitError)),
    handleSubmit,
    // The server's wait before the form may ask again. It is counted down by the button, not spelled out in the line.
    retryAt: isProviderError(submitError) ? submitError.retryAt : undefined,
    resetErrors,
  };
};

export type LoginFormState = {
  /** Changes on every refused sign-in so the form can nudge again. */
  readonly nudgeKey: number;
  readonly canCopyError: boolean;
  readonly canSubmit: boolean;
  readonly errorText: string | undefined;
  readonly handleSubmit: (event: SyntheticEvent<HTMLFormElement>) => void;
  readonly isBusy: boolean;
  readonly loginRef: RefObject<HTMLInputElement | null>;
  /** When the server allows another sign-in, after it refused one for too many requests. */
  readonly retryAt: number | undefined;
  readonly passwordMask: string | undefined;
  readonly passwordRef: RefObject<HTMLInputElement | null>;
  readonly resetErrors: () => void;
  readonly setHasPassword: (hasValue: boolean) => void;
  readonly setLogin: (value: string) => void;
  readonly syncFields: () => void;
  readonly savedLogin: null | string;
};

const readSavedCredentials = async (
  credentials: CredentialStore,
  signal: AbortSignal,
  logger: Logger,
): Promise<Credentials | null> => {
  try {
    return await credentials.get(signal);
  } catch {
    // StrictMode and leaving the form both cancel an outstanding credential request.
    if (!signal.aborted) {
      logger.warn("Credential lookup failed");
    }
    return null;
  }
};

// The chooser can fill the fields before returning the same selected credential.
const canFillSavedCredential = (login: string, password: string, saved?: Credentials): boolean =>
  (login === "" && password === "") || (login === saved?.login && password === saved.password);

const useSavedLogin = ({
  initialLogin,
  isAccountLogin,
  loginRef,
  passwordRef,
  submitCredentials,
  syncFields,
}: {
  readonly initialLogin: string;
  readonly isAccountLogin: boolean;
  readonly loginRef: LoginFields["loginRef"];
  readonly passwordRef: LoginFields["passwordRef"];
  readonly submitCredentials: LoginAction["submit"];
  readonly syncFields: () => void;
}) => {
  const { credentials, logger } = useContestApp();
  const [savedLogin, setSavedLogin] = useState<null | string>(null);

  useEffect(() => {
    if (credentials === undefined || initialLogin.length > 0) {
      return;
    }
    const controller = new AbortController();
    const trySaved = async (): Promise<void> => {
      // Strict Mode immediately cleans up the first effect. Only the surviving form may ask
      // the browser for a one-time account selection.
      await Promise.resolve();
      const isCancelled = () => controller.signal.aborted;
      if (isCancelled()) {
        return;
      }
      const saved = await readSavedCredentials(credentials, controller.signal, logger);
      const login = loginRef.current;
      const password = passwordRef.current;
      if (
        saved === null ||
        login === null ||
        password === null ||
        isCancelled() ||
        !canFillSavedCredential(login.value, password.value, isAccountLogin ? saved : undefined)
      ) {
        return;
      }
      login.value = saved.login;
      password.value = isAccountLogin ? "" : saved.password;
      syncFields();
      setSavedLogin(saved.login);
      submitCredentials(saved, true);
    };
    void trySaved();
    return () => {
      controller.abort();
    };
  }, [
    isAccountLogin,
    credentials,
    logger,
    initialLogin,
    submitCredentials,
    syncFields,
    loginRef,
    passwordRef,
  ]);

  return { savedLogin, setSavedLogin };
};

/** Lifecycle of the sign-in form: field presence, password manager fills, validation and submit. */
export const useLoginForm = (
  initialLogin: string,
  isAccountLogin: boolean,
  action: LoginAction,
): LoginFormState => {
  const [hasLogin, setHasLogin] = useState(initialLogin.trim().length > 0);
  const [hasPassword, setHasPassword] = useState(false);
  const loginRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  usePasswordCleanup(passwordRef);

  const fields = useMemo<LoginFields>(
    () => ({ loginRef, passwordRef, setHasLogin, setHasPassword }),
    [loginRef, passwordRef, setHasLogin, setHasPassword],
  );
  const syncFields = useAutofillSync(fields);
  const [passwordLength, setPasswordLength] = useState(0);
  const { submit: submitCredentials } = action;
  const submitWithMask: LoginAction["submit"] = useCallback(
    (credentials, isSaved) => {
      if (isAccountLogin) {
        setPasswordLength(credentials.password.length);
      }
      submitCredentials(credentials, isSaved);
    },
    [isAccountLogin, submitCredentials],
  );
  const submit = useLoginSubmit({
    action: { ...action, submit: submitWithMask },
    fields,
    shouldClearPassword: isAccountLogin,
  });
  const { savedLogin, setSavedLogin } = useSavedLogin({
    initialLogin,
    isAccountLogin,
    loginRef,
    passwordRef,
    submitCredentials: submitWithMask,
    syncFields,
  });

  const isBusy = action.mutation.isPending;

  const refusedAt =
    action.mutation.isError &&
    isProviderError(action.mutation.error) &&
    action.mutation.error.kind === "invalidCredentials"
      ? action.mutation.submittedAt
      : 0;

  return {
    nudgeKey: refusedAt,
    canSubmit: !isBusy && hasLogin && hasPassword,
    isBusy,
    loginRef,
    passwordMask: isAccountLogin && isBusy ? "•".repeat(passwordLength) : undefined,
    passwordRef,
    setHasPassword,
    setLogin: (value) => {
      setHasLogin(value.trim().length > 0);
    },
    syncFields,
    savedLogin,
    ...submit,
    handleSubmit: (event) => {
      if (!isBusy) {
        setSavedLogin(null);
      }
      submit.handleSubmit(event);
    },
  };
};
