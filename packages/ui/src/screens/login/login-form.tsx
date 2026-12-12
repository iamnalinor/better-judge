import {
  type JSX,
  type RefObject,
  type SyntheticEvent,
  useId,
  useLayoutEffect,
  useRef,
} from "react";

import { Field, PasswordInput, TextInput } from "../../kit/primitives/field.tsx";
import { Spinner } from "../../kit/primitives/icons.tsx";

type LoginFormBodyProps = {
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
  readonly passwordRef: RefObject<HTMLInputElement | null>;
};

const LoginCredentials = ({
  formId,
  isBusy,
  login,
  loginRef,
  onLoginChange,
  onPasswordPresenceChange,
  passwordRef,
}: Pick<
  LoginFormBodyProps,
  "isBusy" | "login" | "loginRef" | "onLoginChange" | "onPasswordPresenceChange" | "passwordRef"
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
  const active = canSubmit ? "prim bg-ink text-paper" : "bg-wash text-muted";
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
  canSubmit,
  errorText,
  isBusy,
  login,
  loginRef,
  nudgeKey = 0,
  onLoginChange,
  onPasswordPresenceChange,
  onSyncFields,
  onSubmit,
  passwordRef,
  savedLogin,
}: LoginFormBodyProps): JSX.Element => {
  const formId = useId();
  const formRef = useNudge(nudgeKey);

  return (
    <form
      autoComplete="on"
      className="mx-auto flex w-full max-w-[380px] flex-col gap-5"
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
        passwordRef={passwordRef}
      />
      {errorText !== undefined && errorText.length > 0 && (
        <div
          className="fade-in bj-fade-in text-footnote text-bad"
          id={`${formId}-error`}
          role="alert"
        >
          {errorText}
        </div>
      )}
      <LoginButton canSubmit={canSubmit} isBusy={isBusy} savedLogin={savedLogin} />
      <p className="m-0 mt-1 text-subhead text-muted">
        Мы не храним, не собираем и не имеем доступа к твоим данным, в том числе паролям и решениям.{" "}
        <a
          className="font-semibold whitespace-nowrap text-ink underline decoration-rule2 underline-offset-[3px] hover:opacity-75"
          href="https://github.com/iamnalinor/better-judge"
          rel="noreferrer"
          target="_blank"
        >
          Подробнее
        </a>
      </p>
    </form>
  );
};
