import {
  type JSX,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
  useId,
  useLayoutEffect,
  useRef,
} from "react";

import { Field, PasswordInput, TextInput } from "../../kit/primitives/field.tsx";
import { Spinner } from "../../kit/primitives/icons.tsx";
import { CopyIcon } from "../parts/copy-icon.tsx";

type LoginFormBodyProps = {
  readonly footnote?: ReactNode;
  readonly canCopyError: boolean;
  readonly canSubmit: boolean;
  readonly errorText?: string;
  readonly isBusy: boolean;
  readonly savedLogin: null | string;
  readonly nudgeKey?: number;
  /** Initial value only: the field stays uncontrolled so a browser autofill is never overwritten by a render. */
  readonly login: string;
  readonly loginRef: RefObject<HTMLInputElement | null>;
  readonly onLoginChange: (value: string) => void;
  readonly onPasswordPresenceChange: (hasValue: boolean) => void;
  readonly onSyncFields: () => void;
  readonly onSubmit: (event: SyntheticEvent<HTMLFormElement>) => void;
  readonly passwordMask: string | undefined;
  readonly passwordRef: RefObject<HTMLInputElement | null>;
};

const LoginCredentials = ({
  formId,
  isBusy,
  login,
  loginRef,
  onLoginChange,
  onPasswordPresenceChange,
  passwordMask,
  passwordRef,
}: Pick<
  LoginFormBodyProps,
  | "isBusy"
  | "login"
  | "loginRef"
  | "onLoginChange"
  | "onPasswordPresenceChange"
  | "passwordMask"
  | "passwordRef"
> & {
  readonly formId: string;
}): JSX.Element => (
  <>
    <Field id={`${formId}-login`} label="Логин">
      <TextInput
        autoCapitalize="off"
        autoComplete="username"
        className="ej-autofill-input bj-autofill-input"
        defaultValue={login}
        disabled={isBusy}
        id={`${formId}-login`}
        name="username"
        onChange={(event) => {
          onLoginChange(event.target.value);
        }}
        ref={loginRef}
        spellCheck={false}
      />
    </Field>
    <Field id={`${formId}-password`} label="Пароль">
      <PasswordInput
        autoComplete="current-password"
        className="ej-autofill-input bj-autofill-input"
        disabled={isBusy}
        id={`${formId}-password`}
        name="password"
        onChange={(event) => {
          onPasswordPresenceChange(event.target.value.length > 0);
        }}
        ref={passwordRef}
        {...(passwordMask !== undefined && { placeholder: passwordMask })}
      />
    </Field>
  </>
);

const useNudge = (nudgeKey: number): RefObject<HTMLFormElement | null> => {
  const formRef = useRef<HTMLFormElement>(null);
  useLayoutEffect(() => {
    const form = formRef.current;
    if (nudgeKey === 0 || form === null) {
      return;
    }
    form.classList.remove("bj-nudge");
    form.getBoundingClientRect();
    form.classList.add("bj-nudge");
  }, [nudgeKey]);
  return formRef;
};

const AUTOFILL_ANIMATIONS = new Set([
  "bj-autofill-start",
  "bj-autofill-end",
  "ej-autofill-start",
  "ej-autofill-cancel",
]);

const LoginButton = ({
  canSubmit,
  isBusy,
  savedLogin,
}: Pick<LoginFormBodyProps, "canSubmit" | "isBusy" | "savedLogin">): JSX.Element => {
  const active = canSubmit
    ? "prim bg-ink text-paper hover:bg-[color-mix(in_srgb,var(--ink)_85%,var(--paper))]"
    : "bg-wash text-muted";
  const busyLabel = savedLogin === null ? "Входим" : `Входим как ${savedLogin}`;
  return (
    <button
      className={`press bj-press mt-1 flex h-[46px] items-center justify-center gap-2.5 rounded-md border-0 font-semibold ${isBusy ? "cursor-progress bg-wash text-muted" : active}`}
      disabled={!canSubmit}
      type="submit"
    >
      {isBusy && <Spinner />}
      {isBusy ? busyLabel : "Войти"}
    </button>
  );
};

export const LoginFormBody = ({
  canCopyError,
  canSubmit,
  errorText,
  footnote,
  isBusy,
  login,
  loginRef,
  nudgeKey = 0,
  onLoginChange,
  onPasswordPresenceChange,
  onSyncFields,
  onSubmit,
  passwordMask,
  passwordRef,
  savedLogin,
}: LoginFormBodyProps): JSX.Element => {
  const formId = useId();
  const formRef = useNudge(nudgeKey);
  const errorRef = useRef<HTMLSpanElement>(null);

  return (
    <form
      autoComplete="on"
      className="mx-auto flex w-full max-w-[380px] flex-col gap-5 text-subhead"
      onAnimationStart={(event) => {
        if (AUTOFILL_ANIMATIONS.has(event.animationName)) {
          onSyncFields();
        }
      }}
      onFocus={onSyncFields}
      onInput={onSyncFields}
      onKeyDown={(event) => {
        // Enter submits through the default button, which must be enabled before the browser acts on the key.
        if (event.key === "Enter") {
          onSyncFields();
        }
      }}
      onSubmit={onSubmit}
      ref={formRef}
    >
      <h1 className="m-0 mb-3 text-headline font-bold tracking-[-0.01em] text-ink">
        Вход в <span className="text-thm">ejudge</span>
      </h1>
      <LoginCredentials
        formId={formId}
        isBusy={isBusy}
        login={login}
        loginRef={loginRef}
        onLoginChange={onLoginChange}
        onPasswordPresenceChange={onPasswordPresenceChange}
        passwordMask={passwordMask}
        passwordRef={passwordRef}
      />
      {errorText !== undefined && errorText.length > 0 && (
        <div
          className="fade-in bj-fade-in flex items-center justify-between gap-2 text-footnote text-bad"
          id={`${formId}-error`}
          role="alert"
        >
          <span className="min-w-0 wrap-break-word whitespace-pre-wrap" ref={errorRef}>
            {canCopyError && "Вход в eJudge · "}
            <span>{errorText}</span>
          </span>
          {canCopyError && (
            <CopyIcon
              compact
              copySource={errorRef}
              text={`Вход в eJudge · ${errorText}`}
              title="Скопировать ошибку"
            />
          )}
        </div>
      )}
      <LoginButton canSubmit={canSubmit} isBusy={isBusy} savedLogin={savedLogin} />
      {footnote}
    </form>
  );
};
