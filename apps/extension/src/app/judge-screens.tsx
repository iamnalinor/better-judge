import { createContext, use, useEffect, useState } from "react";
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
import { useCourse } from "./course.ts";
import { type CoursePages, createJudgeApp } from "./create-judge-app.ts";
import { InsecureNotice } from "./insecure-notice.tsx";

const routerAdapter = reactRouterAdapter("");

const CourseContext = createContext<CoursePages | undefined>(undefined);

const Shell = () => {
  const { contestId } = useParams<{ contestId?: string }>();
  const { title } = useCourse(use(CourseContext), contestId);
  return (
    <AppFrame contestId={contestId} contestTitle={title}>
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
  const [{ app, course, router }] = useState(() => ({
    ...createJudgeApp(address.instance),
    router: createRouter(address),
  }));
  useEffect(installClassicScrollbarFade, []);
  return (
    <ContestAppProvider app={app} router={routerAdapter}>
      <CourseContext value={course}>
        <RouterProvider router={router} />
      </CourseContext>
    </ContestAppProvider>
  );
};
