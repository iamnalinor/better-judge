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

import { useMessages } from "../../i18n/messages.ts";
import { Button } from "../primitives/button.tsx";
import { CopyIcon } from "../primitives/copy-icon.tsx";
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
  readonly passwordRef: RefObject<HTMLInputElement | null>;
  readonly onLoginChange: (value: string) => void;
  readonly onSubmit: (event: SyntheticEvent<HTMLFormElement>) => void;
};

const ReauthError = ({
  error,
  id,
}: {
  readonly error: string;
  readonly id: string;
}): JSX.Element => {
  const m = useMessages();
  const errorRef = useRef<HTMLSpanElement>(null);
  return (
    <div className="flex items-start gap-2 text-footnote text-bad" id={id} role="alert">
      <span className="min-w-0 wrap-break-word whitespace-pre-wrap" ref={errorRef}>
        {error}
      </span>
      <CopyIcon compact copySource={errorRef} text={error} title={m.copyError} />
    </div>
  );
};

const ReauthPasswordField = ({
  busy,
  error,
  errorId,
  hasError,
  onPresenceChange,
  passwordId,
  passwordRef,
}: {
  readonly busy: boolean;
  readonly error: string | undefined;
  readonly errorId: string;
  readonly hasError: boolean;
  readonly onPresenceChange: (hasPasswordValue: boolean) => void;
  readonly passwordId: string;
  readonly passwordRef: RefObject<HTMLInputElement | null>;
}): JSX.Element => {
  const m = useMessages();
  return (
    <Field id={passwordId} label={m.password}>
      <PasswordInput
        aria-describedby={hasError ? errorId : undefined}
        autoComplete="current-password"
        disabled={busy}
        id={passwordId}
        invalid={hasError}
        name="password"
        onAnimationStart={() => {
          onPresenceChange((passwordRef.current?.value.length ?? 0) > 0);
        }}
        onChange={(event) => {
          onPresenceChange(event.target.value.length > 0);
        }}
        onInput={(event) => {
          onPresenceChange(event.currentTarget.value.length > 0);
        }}
        ref={passwordRef}
      />
      {hasError && error !== undefined && <ReauthError error={error} id={errorId} />}
    </Field>
  );
};

const ReauthForm = ({
  busy,
  error,
  login,
  onLoginChange,
  onSubmit,
  passwordRef,
}: ReauthFormProps): JSX.Element => {
  const m = useMessages();
  const [hasPassword, setHasPassword] = useState(false);
  const formId = useId();
  const loginId = `${formId}-login`;
  const passwordId = `${formId}-password`;
  const errorId = `${formId}-error`;
  const hasError = error !== undefined && error.length > 0;

  useLayoutEffect(() => {
    const input = passwordRef.current;
    return () => {
      if (input !== null) {
        input.value = "";
      }
    };
  }, [passwordRef]);

  return (
    <form
      autoComplete="on"
      className="flex flex-col gap-4"
      onReset={() => {
        setHasPassword(false);
      }}
      onSubmit={onSubmit}
    >
      <Field id={loginId} label={m.username}>
        <TextInput
          aria-describedby={hasError ? errorId : undefined}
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
      <ReauthPasswordField
        busy={busy}
        error={error}
        errorId={errorId}
        hasError={hasError}
        onPresenceChange={setHasPassword}
        passwordId={passwordId}
        passwordRef={passwordRef}
      />
      <Button
        className="mt-1 w-full"
        disabled={login.trim().length === 0 || !hasPassword || busy}
        loading={busy}
        size="lg"
        type="submit"
        variant="primary"
      >
        {busy ? m.signingIn : m.signIn}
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
  title,
}: ReauthModalProps): JSX.Element | null => {
  const m = useMessages();
  const [login, setLogin] = useState(initialLogin);
  const [syncedInitial, setSyncedInitial] = useState(initialLogin);
  const passwordRef = useRef<HTMLInputElement>(null);
  const lastLoginRef = useRef(initialLogin);

  useLayoutEffect(() => {
    if (lastLoginRef.current === initialLogin) {
      return;
    }
    lastLoginRef.current = initialLogin;
    passwordRef.current?.form?.querySelector<HTMLInputElement>('input[name="username"]')?.focus({
      preventScroll: true,
    });
  }, [initialLogin]);

  useLayoutEffect(() => {
    if (!open && passwordRef.current !== null) {
      passwordRef.current.value = "";
    }
  }, [open]);

  if (syncedInitial !== initialLogin) {
    setSyncedInitial(initialLogin);
    setLogin(initialLogin);
  }

  const handleClose = (): void => {
    passwordRef.current?.form?.reset();
    onClose();
  };

  const handleSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const trimmed = login.trim();
    const password = passwordRef.current?.value ?? "";
    if (busy || trimmed.length === 0 || password.length === 0) {
      return;
    }
    event.currentTarget.reset();
    onSubmit({ login: trimmed, password });
  };

  return (
    <Modal
      dismissible={!busy}
      onClose={handleClose}
      open={open}
      size="md"
      title={title ?? m.signInContinue}
    >
      <ReauthForm
        busy={busy}
        key={initialLogin}
        login={login}
        onLoginChange={setLogin}
        onSubmit={handleSubmit}
        passwordRef={passwordRef}
        {...(error !== undefined && { error })}
      />
    </Modal>
  );
};
