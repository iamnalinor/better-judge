import { type JSX, type RefObject, type SyntheticEvent, useId } from "react";

import { Button } from "../../kit/primitives/button.tsx";
import { Field, PasswordInput, TextInput } from "../../kit/primitives/field.tsx";

type LoginFormBodyProps = {
  readonly canSubmit: boolean;
  readonly errorText?: string;
  readonly fixedContestId?: string;
  readonly isBusy: boolean;
  /** Initial value only: the field stays uncontrolled so a browser autofill is never overwritten by a render. */
  readonly login: string;
  readonly loginRef: RefObject<HTMLInputElement | null>;
  readonly manualContest: string;
  readonly onLoginChange: (value: string) => void;
  readonly onManualContestChange: (value: string) => void;
  readonly onPasswordPresenceChange: (hasValue: boolean) => void;
  readonly onSyncFields: () => void;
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

const LoginCredentials = ({
  errorId,
  errorText,
  formId,
  hasError,
  isBusy,
  login,
  loginRef,
  onLoginChange,
  onPasswordPresenceChange,
  passwordRef,
}: Pick<
  LoginFormBodyProps,
  | "errorText"
  | "isBusy"
  | "login"
  | "loginRef"
  | "onLoginChange"
  | "onPasswordPresenceChange"
  | "passwordRef"
> & {
  readonly formId: string;
  readonly errorId: string;
  readonly hasError: boolean;
}): JSX.Element => (
  <>
    <Field id={`${formId}-login`} label="Логин">
      <TextInput
        autoCapitalize="off"
        autoComplete="username"
        defaultValue={login}
        disabled={isBusy}
        id={`${formId}-login`}
        invalid={hasError}
        name="username"
        onChange={(event) => {
          onLoginChange(event.target.value);
        }}
        ref={loginRef}
        spellCheck={false}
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
  </>
);

export const LoginFormBody = ({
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
  onSyncFields,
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
      onFocus={onSyncFields}
      onInput={onSyncFields}
      onKeyDown={(event) => {
        // Enter submits through the default button, which must be enabled before the browser acts on the key.
        if (event.key === "Enter") {
          onSyncFields();
        }
      }}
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
      <LoginCredentials
        errorId={errorId}
        formId={formId}
        hasError={hasError}
        isBusy={isBusy}
        login={login}
        loginRef={loginRef}
        onLoginChange={onLoginChange}
        onPasswordPresenceChange={onPasswordPresenceChange}
        passwordRef={passwordRef}
        {...(errorText !== undefined && { errorText })}
      />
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
