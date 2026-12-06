import { type JSX, useEffect } from "react";

import { useContestApp, useRouterAdapter } from "../../app/contest-app-provider.tsx";
import { readSearchParams, sanitizeNextPath } from "../parts/route-params.ts";
import { LoginFormBody } from "./login-form.tsx";
import { useLoginAction } from "./use-login-action.ts";
import { useLoginForm } from "./use-login-form.ts";

export type LoginViewProps = {
  readonly contestId?: string;
  readonly initialLogin?: string;
  readonly onSuccess?: (contestId: string) => void;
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
