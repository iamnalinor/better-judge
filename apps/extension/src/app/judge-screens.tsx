import { createContext, use, useEffect, useState } from "react";
import { createHashRouter, Outlet, RouterProvider, useParams } from "react-router";

import { AppFrame, ContestGate, HeaderBar, RouteError } from "@better-judge/app-shell";
import {
  ContestAppProvider,
  contestHref,
  describeUiError,
  errorPanelSummary,
  ErrorPanel,
  installClassicScrollbarFade,
  LoginView,
  useContestApp,
} from "@better-judge/ui";
import { createContestRoutes, reactRouterAdapter } from "@better-judge/ui/react-router";

import { type JudgeAddress, judgeHost } from "../domain/judge-address.ts";
import { ContestList } from "./contest-list.tsx";
import { useCourse } from "./course.ts";
import { type CoursePages, createJudgeApp } from "./create-judge-app.ts";

const routerAdapter = reactRouterAdapter("");

const CourseContext = createContext<CoursePages | null>(null);

const Shell = () => {
  const { contestId } = useParams<{ contestId?: string }>();
  const course = use(CourseContext);
  if (course === null) {
    throw new Error("Missing CourseContext");
  }
  const { title, failure } = useCourse(course, contestId);
  const copy = failure === undefined ? undefined : describeUiError(failure);
  return (
    <AppFrame contestId={contestId} contestTitle={title}>
      {copy !== undefined && (
        <ErrorPanel compact title={copy.title} summary={errorPanelSummary(copy)} />
      )}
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
    <LoginView
      footnote={
        <span className="text-footnote text-muted wrap-anywhere">
          Вход на {judgeHost(instance)}
        </span>
      }
    />
  );
};

const ShellError = () => <RouteError header={<HeaderBar contestId={undefined} />} />;

const createRouter = ({ contestId }: JudgeAddress) => {
  if (contestId !== undefined && location.hash === "") {
    history.replaceState(null, "", `#${contestHref.problem("", contestId)}`);
  }
  return createHashRouter(
    createContestRoutes({ layout: Shell, login: Login, contests: ContestList }).map((route) => ({
      ...route,
      ErrorBoundary: ShellError,
    })),
  );
};

export const JudgeScreens = ({ address }: { readonly address: JudgeAddress }) => {
  const [screens, setScreens] = useState<{
    readonly course: CoursePages;
    readonly app: ReturnType<typeof createJudgeApp>["app"];
    readonly router: ReturnType<typeof createRouter>;
  }>();
  useEffect(() => {
    const { app, course, dispose } = createJudgeApp(address.instance);
    const router = createRouter(address);
    // eslint-disable-next-line react-hooks/set-state-in-effect, @eslint-react/set-state-in-effect -- Only an effect can pair creating the app with disposing of it, also in Strict Mode.
    setScreens({ app, course, router });
    return () => {
      router.dispose();
      dispose();
    };
  }, [address]);
  useEffect(installClassicScrollbarFade, []);
  if (screens === undefined) {
    return null;
  }
  const { app, course, router } = screens;
  return (
    <ContestAppProvider app={app} router={routerAdapter}>
      <CourseContext value={course}>
        <RouterProvider router={router} />
      </CourseContext>
    </ContestAppProvider>
  );
};
