import {
  type RefObject,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { Credentials } from "@better-judge/contract";

import type { LoginAction } from "./use-login-action.ts";

import { useContestApp } from "../../app/contest-app-provider.tsx";
import { formatInlineError } from "../parts/error-view.ts";
import { parseManualContestInput } from "../parts/route-params.ts";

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
    const credentials: Credentials = {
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

export type LoginFormState = {
  readonly canSubmit: boolean;
  readonly errorText: string | undefined;
  readonly handleSubmit: (event: SyntheticEvent<HTMLFormElement>) => void;
  readonly isBusy: boolean;
  readonly login: string;
  readonly loginRef: RefObject<HTMLInputElement | null>;
  readonly manualContest: string;
  readonly passwordRef: RefObject<HTMLInputElement | null>;
  readonly resetErrors: () => void;
  readonly setHasPassword: (hasValue: boolean) => void;
  readonly setLogin: (value: string) => void;
  readonly setManualContest: (value: string) => void;
  readonly syncFields: () => void;
};

/** Lifecycle of the sign-in form: field presence, password manager fills, validation and submit. */
export const useLoginForm = (
  initialLogin: string,
  fixedContestId: string | undefined,
  action: LoginAction,
): LoginFormState => {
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
