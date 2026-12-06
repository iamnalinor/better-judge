import { type JSX, type SyntheticEvent, useId, useState } from "react";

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
  readonly password: string;
  readonly onLoginChange: (value: string) => void;
  readonly onPasswordChange: (value: string) => void;
  readonly onSubmit: (event: SyntheticEvent<HTMLFormElement>) => void;
};

const ReauthForm = ({
  busy,
  error,
  login,
  onLoginChange,
  onPasswordChange,
  onSubmit,
  password,
}: ReauthFormProps): JSX.Element => {
  const formId = useId();
  const loginId = `${formId}-login`;
  const passwordId = `${formId}-password`;
  const errorId = `${formId}-error`;
  const hasError = error !== undefined && error.length > 0;
  const canSubmit = login.trim().length > 0 && password.length > 0 && !busy;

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
            onPasswordChange(event.target.value);
          }}
          value={password}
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

/** Presentational re-authentication dialog; credential exchange stays outside the component. */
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
  const [password, setPassword] = useState("");
  const [syncedInitial, setSyncedInitial] = useState(initialLogin);

  if (syncedInitial !== initialLogin) {
    setSyncedInitial(initialLogin);
    setLogin(initialLogin);
  }

  const handleClose = (): void => {
    setPassword("");
    onClose();
  };

  const handleSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const trimmed = login.trim();
    if (busy || trimmed.length === 0 || password.length === 0) {
      return;
    }
    onSubmit({ login: trimmed, password });
  };

  return (
    <Modal dismissible={!busy} onClose={handleClose} open={open} size="md" title={title}>
      <ReauthForm
        busy={busy}
        login={login}
        onLoginChange={setLogin}
        onPasswordChange={setPassword}
        onSubmit={handleSubmit}
        password={password}
        {...(error !== undefined && { error })}
      />
    </Modal>
  );
};
