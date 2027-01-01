import { type JSX, type ReactNode, useEffect } from "react";

import type { Credentials } from "@better-judge/contract";

import {
  useAccountUser,
  useContestApp,
  useDocumentTitle,
  useRouterAdapter,
} from "../../app/contest-app-provider.tsx";
import { useMessages } from "../../i18n/messages.ts";
import { contestHref } from "../../router/paths.ts";
import { parseContestRoute, readSearchParams, sanitizeNextPath } from "../parts/route-params.ts";
import { AccountDestination } from "./account-destination.tsx";
import { LoginFormBody } from "./login-form.tsx";
import { useFilledLogin } from "./use-filled-login.ts";
import { useLoginAction } from "./use-login-action.ts";
import { useLoginForm } from "./use-login-form.ts";

export type LoginViewProps = {
  readonly contestId?: string;
  readonly initialLogin?: string;
  readonly onSuccess?: (contestId: string) => void;
  readonly footnote?: ReactNode;
  /** Replaces the heading, for example to name the server that receives the password. */
  readonly title?: ReactNode;
  /**
  Asks the host once for a login and password to put into the empty form. The user still presses the
  button. The host must forget the values as it returns them.
  */
  readonly takeFilled?: () => Credentials | undefined;
};

const useLoginRoute = (contestIdProp?: string) => {
  const m = useMessages();
  const app = useContestApp();
  const router = useRouterAdapter();
  const navigate = router.useNavigate();
  const { pathname, search } = router.useLocation();
  const params = readSearchParams(search);
  const next = sanitizeNextPath(params.get("next"), router.basePath);
  const nextId =
    next === null
      ? undefined
      : parseContestRoute(next.split(/[?#]/u, 1)[0] ?? "", router.basePath).contestId;
  const contestId = [
    contestIdProp,
    params.get("contestId"),
    params.get("contest_id"),
    nextId,
    app.defaultContestId,
  ]
    .map((value) => value?.trim())
    .find((value) => value !== undefined && value.length > 0);
  const isAccountLogin = app.account !== undefined;
  const shouldShowCatalog = !isAccountLogin && contestId === undefined;
  useDocumentTitle(shouldShowCatalog ? undefined : m.login);
  useEffect(() => {
    if (shouldShowCatalog && pathname === contestHref.login(router.basePath)) {
      void navigate(contestHref.list(router.basePath), { replace: true });
    }
  }, [navigate, pathname, router.basePath, shouldShowCatalog]);
  return { contestId, isAccountLogin, next, nextId, shouldShowCatalog };
};

/** Provider-agnostic login screen; keeps password uncontrolled in DOM and clears it on unmount. */
export const LoginView = ({
  contestId: contestIdProp,
  initialLogin = "",
  onSuccess,
  footnote,
  takeFilled,
  title,
}: LoginViewProps): JSX.Element | null => {
  const route = useLoginRoute(contestIdProp);
  const user = useAccountUser();
  useEffect(() => {
    if (route.shouldShowCatalog || (user !== undefined && route.isAccountLogin)) {
      takeFilled?.();
    }
  }, [route.shouldShowCatalog, route.isAccountLogin, user, takeFilled]);
  if (route.shouldShowCatalog) {
    return null;
  }
  if (user !== undefined && route.isAccountLogin) {
    return (
      <AccountDestination
        contestId={route.nextId}
        key={route.next}
        nextTarget={route.next}
        onSuccess={onSuccess}
      />
    );
  }
  const contestId = route.isAccountLogin ? undefined : route.contestId;
  const nextTarget = route.nextId === undefined || route.nextId === contestId ? route.next : null;
  return (
    <SignInForm
      contestId={contestId}
      footnote={footnote}
      initialLogin={initialLogin}
      isAccountLogin={route.isAccountLogin}
      key={contestId ?? "account"}
      nextTarget={nextTarget}
      onSuccess={onSuccess}
      takeFilled={takeFilled}
      title={title}
    />
  );
};

const SignInForm = ({
  contestId,
  footnote,
  initialLogin,
  isAccountLogin,
  nextTarget,
  onSuccess,
  takeFilled,
  title,
}: {
  readonly contestId: string | undefined;
  readonly footnote: ReactNode;
  readonly initialLogin: string;
  readonly isAccountLogin: boolean;
  readonly nextTarget: null | string;
  readonly onSuccess: LoginViewProps["onSuccess"];
  readonly takeFilled: LoginViewProps["takeFilled"];
  readonly title: ReactNode;
}): JSX.Element => {
  const action = useLoginAction(contestId, nextTarget, onSuccess);
  const form = useLoginForm(initialLogin, isAccountLogin, action);
  useFilledLogin(form, takeFilled);

  return (
    <main className="flex flex-1 items-center px-4 pt-8 pb-24 sm:px-6 sm:pb-32">
      <LoginFormBody
        canCopyError={form.canCopyError}
        canSubmit={form.canSubmit}
        footnote={footnote}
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
        passwordMask={form.passwordMask}
        passwordRef={form.passwordRef}
        retryAt={form.retryAt}
        savedLogin={form.savedLogin}
        title={title}
        {...(form.errorText !== undefined && { errorText: form.errorText })}
      />
    </main>
  );
};
