import { type JSX, useEffect } from "react";

import { useContestApp, useRouterAdapter } from "../../app/contest-app-provider.tsx";
import { contestHref } from "../../router/paths.ts";
import { parseContestRoute, readSearchParams, sanitizeNextPath } from "../parts/route-params.ts";
import { LoginFormBody } from "./login-form.tsx";
import { useLoginAction } from "./use-login-action.ts";
import { useLoginForm } from "./use-login-form.ts";

export type LoginViewProps = {
  readonly contestId?: string;
  readonly initialLogin?: string;
  readonly onSuccess?: (contestId: string) => void;
};

/** Provider-agnostic login screen; keeps password uncontrolled in DOM and clears it on unmount. */
export const LoginView = ({
  contestId: contestIdProp,
  initialLogin = "",
  onSuccess,
}: LoginViewProps): JSX.Element | null => {
  const app = useContestApp();
  const router = useRouterAdapter();
  const navigate = router.useNavigate();
  const { pathname, search } = router.useLocation();
  const searchParams = readSearchParams(search);
  const nextTarget = sanitizeNextPath(searchParams.get("next"), router.basePath);
  const contestId = [
    contestIdProp,
    searchParams.get("contestId"),
    searchParams.get("contest_id"),
    nextTarget === null
      ? undefined
      : parseContestRoute(nextTarget.split(/[?#]/, 1)[0] ?? "", router.basePath).contestId,
    app.defaultContestId,
  ]
    .map((value) => value?.trim())
    .find((value) => value !== undefined && value.length > 0);

  useEffect(() => {
    if (contestId === undefined && pathname === contestHref.login(router.basePath)) {
      void navigate(contestHref.list(router.basePath), { replace: true });
    } else if (contestId !== undefined) {
      document.title = "Вход в ejudge";
    }
  }, [contestId, navigate, pathname, router.basePath]);
  return contestId === undefined ? null : (
    <ContestLogin
      contestId={contestId}
      initialLogin={initialLogin}
      key={contestId}
      nextTarget={nextTarget}
      onSuccess={onSuccess}
    />
  );
};

const ContestLogin = ({
  contestId,
  initialLogin,
  nextTarget,
  onSuccess,
}: {
  readonly contestId: string;
  readonly initialLogin: string;
  readonly nextTarget: ReturnType<typeof sanitizeNextPath>;
  readonly onSuccess: LoginViewProps["onSuccess"];
}): JSX.Element => {
  const form = useLoginForm(initialLogin, contestId, useLoginAction(nextTarget, onSuccess));

  return (
    <main className="flex flex-1 items-center px-4 pt-8 pb-24 sm:px-6 sm:pb-32">
      <LoginFormBody
        canSubmit={form.canSubmit}
        isBusy={form.isBusy}
        login={initialLogin}
        loginRef={form.loginRef}
        nudgeKey={form.nudgeKey}
        onLoginChange={(value) => {
          form.setLogin(value);
          form.resetErrors();
        }}
        onPasswordPresenceChange={(hasValue) => {
          form.setHasPassword(hasValue);
          form.resetErrors();
        }}
        onSubmit={form.handleSubmit}
        onSyncFields={form.syncFields}
        passwordRef={form.passwordRef}
        savedLogin={form.savedLogin}
        {...(form.errorText !== undefined && { errorText: form.errorText })}
      />
    </main>
  );
};
