import {
  type JSX,
  type RefObject,
  type SyntheticEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import type { Credentials } from "@better-judge/contract";

import { Button } from "../primitives/button.tsx";
import { Field, PasswordInput, TextInput } from "../primitives/field.tsx";
import { Modal } from "./modal.tsx";

export type ReauthModalProps = {
  readonly open: boolean;
  readonly title?: string;
  readonly initialLogin?: string;
  readonly error?: string;
  readonly busy?: boolean;
  readonly onClose: () => void;
  readonly onSubmit: (credentials: Credentials) => void;
};

type ReauthFormProps = {
  readonly busy: boolean;
  readonly error?: string;
  readonly login: string;
  readonly hasPassword: boolean;
  readonly passwordRef: RefObject<HTMLInputElement | null>;
  readonly onLoginChange: (value: string) => void;
  readonly onPasswordPresenceChange: (hasValue: boolean) => void;
  readonly onSubmit: (event: SyntheticEvent<HTMLFormElement>) => void;
};

const clearPasswordRef = (ref: RefObject<HTMLInputElement | null>): void => {
  const input = ref.current;
  if (input !== null) {
    input.value = "";
  }
};

const ReauthForm = ({
  busy,
  error,
  hasPassword,
  login,
  onLoginChange,
  onPasswordPresenceChange,
  onSubmit,
  passwordRef,
}: ReauthFormProps): JSX.Element => {
  const formId = useId();
  const loginId = `${formId}-login`;
  const passwordId = `${formId}-password`;
  const errorId = `${formId}-error`;
  const hasError = error !== undefined && error.length > 0;
  const canSubmit = login.trim().length > 0 && hasPassword && !busy;

  useLayoutEffect(() => {
    const input = passwordRef.current;
    return () => {
      if (input !== null) {
        input.value = "";
      }
    };
  }, [passwordRef]);

  return (
    <form autoComplete="on" className="flex flex-col gap-4" onSubmit={onSubmit}>
      <Field id={loginId} label="Логин">
        <TextInput
          autoCapitalize="off"
          autoComplete="username"
          disabled={busy}
          id={loginId}
          invalid={hasError}
          name="username"
          onChange={(event) => {
            onLoginChange(event.target.value);
          }}
          spellCheck={false}
          value={login}
        />
      </Field>
      <Field errorId={errorId} id={passwordId} label="Пароль" {...(hasError && { error })}>
        <PasswordInput
          aria-describedby={hasError ? errorId : undefined}
          autoComplete="current-password"
          disabled={busy}
          id={passwordId}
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
        loading={busy}
        size="lg"
        type="submit"
        variant="primary"
      >
        {busy ? "Входим" : "Войти"}
      </Button>
    </form>
  );
};

/** Presentational re-authentication dialog; password stays uncontrolled in the DOM and is cleared on submit/close. */
export const ReauthModal = ({
  busy = false,
  error,
  initialLogin = "",
  onClose,
  onSubmit,
  open,
  title = "Войди, чтобы продолжить",
}: ReauthModalProps): JSX.Element | null => {
  const [login, setLogin] = useState(initialLogin);
  const [hasPassword, setHasPassword] = useState(false);
  const [syncedInitial, setSyncedInitial] = useState(initialLogin);
  const passwordRef = useRef<HTMLInputElement>(null);

  if (syncedInitial !== initialLogin) {
    setSyncedInitial(initialLogin);
    setLogin(initialLogin);
  }
  if (!open && hasPassword) {
    setHasPassword(false);
  }

  const handleClose = (): void => {
    clearPasswordRef(passwordRef);
    setHasPassword(false);
    onClose();
  };

  const handleSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const trimmed = login.trim();
    const password = passwordRef.current?.value ?? "";
    if (busy || trimmed.length === 0 || password.length === 0) {
      return;
    }
    clearPasswordRef(passwordRef);
    setHasPassword(false);
    onSubmit({ login: trimmed, password });
  };

  return (
    <Modal dismissible={!busy} onClose={handleClose} open={open} size="md" title={title}>
      <ReauthForm
        busy={busy}
        hasPassword={hasPassword}
        login={login}
        onLoginChange={setLogin}
        onPasswordPresenceChange={setHasPassword}
        onSubmit={handleSubmit}
        passwordRef={passwordRef}
        {...(error !== undefined && { error })}
      />
    </Modal>
  );
};
