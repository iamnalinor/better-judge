import { useEffect, useState } from "react";
import { createHashRouter, Outlet, RouterProvider, useParams } from "react-router";

import { AppFrame, ContestGate, HeaderBar, RouteError } from "@better-judge/app-shell";
import {
  ContestAppProvider,
  contestHref,
  installClassicScrollbarFade,
  LoginView,
  useContestApp,
} from "@better-judge/ui";
import { createContestRoutes, reactRouterAdapter } from "@better-judge/ui/react-router";

import { type JudgeAddress, judgeHost } from "../domain/judge-address.ts";
import { createJudgeApp } from "./create-judge-app.ts";
import { InsecureNotice } from "./insecure-notice.tsx";

const routerAdapter = reactRouterAdapter("");

const Shell = () => {
  const { contestId } = useParams<{ contestId?: string }>();
  return (
    <AppFrame contestId={contestId}>
      {contestId === undefined ? (
        <Outlet />
      ) : (
        <ContestGate contestId={contestId}>
          <Outlet />
        </ContestGate>
      )}
    </AppFrame>
  );
};

/** Names the server that receives the password: the address bar shows only the extension. */
const Login = () => {
  const { instance } = useContestApp();
  return (
    <>
      <InsecureNotice instance={instance} />
      <LoginView
        footnote={
          <span className="text-footnote wrap-anywhere text-muted">
            Вход на {judgeHost(instance)}
          </span>
        }
      />
    </>
  );
};

const ShellError = () => <RouteError header={<HeaderBar contestId={undefined} />} />;

const createRouter = ({ contestId }: JudgeAddress) => {
  if (contestId !== undefined && location.hash === "") {
    history.replaceState(null, "", `#${contestHref.problem("", contestId)}`);
  }
  return createHashRouter(
    createContestRoutes({ layout: Shell, login: Login }).map((route) => ({
      ...route,
      ErrorBoundary: ShellError,
    })),
  );
};

export const JudgeScreens = ({ address }: { readonly address: JudgeAddress }) => {
  const [screens, setScreens] = useState<{
    readonly app: ReturnType<typeof createJudgeApp>["app"];
    readonly router: ReturnType<typeof createRouter>;
  }>();
  useEffect(() => {
    const { app, dispose } = createJudgeApp(address.instance);
    const router = createRouter(address);
    // eslint-disable-next-line react-hooks/set-state-in-effect, @eslint-react/set-state-in-effect -- Only an effect can pair creating the app with disposing of it, also in Strict Mode.
    setScreens({ app, router });
    return () => {
      router.dispose();
      dispose();
    };
  }, [address]);
  useEffect(installClassicScrollbarFade, []);
  if (screens === undefined) {
    return null;
  }
  const { app, router } = screens;
  return (
    <ContestAppProvider app={app} router={routerAdapter}>
      <RouterProvider router={router} />
    </ContestAppProvider>
  );
};
