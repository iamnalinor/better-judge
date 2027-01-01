import { createContext, use, useEffect, useState } from "react";
import {
  createHashRouter,
  Outlet,
  RouterProvider,
  useLocation,
  useParams,
  useRouteError,
} from "react-router";

import type { Credentials } from "@better-judge/contract";

import { AppFrame, ContestGate, HeaderBar, RouteError } from "@better-judge/app-shell";
import {
  ContestAppProvider,
  contestHref,
  installClassicScrollbarFade,
  LoginView,
  parseContestPath,
  useContestApp,
} from "@better-judge/ui";
import { createContestRoutes, reactRouterAdapter } from "@better-judge/ui/react-router";

import type { SiteParticipant } from "../domain/filled-login.ts";

import { parseContestId, routeContestId } from "../domain/app-route.ts";
import { type JudgeAddress, judgeHost } from "../domain/judge-address.ts";
import { useAppMessages } from "../messages.ts";
import { reportStartupError } from "../startup-error.ts";
import { createOnce } from "../storage/once.ts";
import { CourseContext, useCourse } from "./course.ts";
import { type CoursePages, createJudgeApp } from "./create-judge-app.ts";
import { followPage, isEmbedded, notifyPage } from "./embedding.ts";
import { onFirstAuthenticatedUser } from "./first-sign-in.ts";
import { type AccountRestore, RestoreGate, useAccountRestoration } from "./restore-gate.tsx";
import { SiteLink } from "./site-link.tsx";

const routerAdapter = reactRouterAdapter("");

/** The contest this page was opened for: some screens show none of their own. */
const AddressContext = createContext<JudgeAddress | undefined>(undefined);
/** The login from the page of the judge, for the first sign-in form that appears. */
const LoginContext = createContext<(() => Credentials | undefined) | undefined>(undefined);
const RestoreContext = createContext<AccountRestore | undefined>(undefined);

const useRouteContestId = (): string | undefined =>
  parseContestId(useParams<{ contestId?: string }>().contestId ?? "");

const OriginalLink = ({ isCompact = false }: { readonly isCompact?: boolean }) => {
  const contestId = useRouteContestId();
  const address = use(AddressContext);
  return (
    !isEmbedded &&
    address !== undefined && (
      <SiteLink
        address={contestId === undefined ? address : { ...address, contestId }}
        isCompact={isCompact}
      />
    )
  );
};

// The router may mount an empty root while its first lazy module is still pending.
const FirstScreenContext = createContext<(() => JudgeAddress | undefined) | undefined>(undefined);
const useFirstScreen = (status: "better-judge:failed" | "better-judge:ready", error?: unknown) => {
  const take = use(FirstScreenContext);
  useEffect(() => {
    const address = take?.();
    if (!isEmbedded || address === undefined) {
      return;
    }

    if (error !== undefined) {
      void reportStartupError("initial route", error);
    }
    notifyPage(address, status);
  }, [status, take, error]);
};

const isLoginTarget = (address: JudgeAddress | undefined, hash: string): boolean => {
  const path = hash.slice(1).split("?", 1)[0] ?? "";
  return (
    address?.contestId !== undefined &&
    routeContestId(hash) === address.contestId &&
    parseContestPath(path).kind !== "unknown"
  );
};

const noRestore: AccountRestore = {
  shouldRestore: false,
  clear: () => undefined,
  restore: async () => {
    await Promise.resolve();
  },
};

const Shell = () => {
  useFirstScreen("better-judge:ready");
  const contestId = useRouteContestId();
  const takeLogin = use(LoginContext);
  const address = use(AddressContext);
  const accountRestore = use(RestoreContext) ?? noRestore;
  const restoration = useAccountRestoration(accountRestore);
  const { pathname, search } = useLocation();
  useEffect(() => {
    if (!isLoginTarget(address, `#${pathname}${search}`)) {
      takeLogin?.();
    }
  }, [address, pathname, search, takeLogin]);
  const course = use(CourseContext);
  if (course === null) {
    throw new Error("Missing CourseContext");
  }
  const { title } = useCourse(course, contestId);
  const isReady = restoration.phase.kind === "ready";
  return (
    <AppFrame
      contestId={isReady ? contestId : undefined}
      contestTitle={title}
      siteLink={<OriginalLink isCompact />}
    >
      <RestoreGate
        contestId={contestId}
        footnote={isEmbedded ? undefined : <OriginalLink />}
        restoration={restoration}
      >
        {contestId === undefined ? (
          <Outlet />
        ) : (
          <ContestGate contestId={contestId}>
            <Outlet />
          </ContestGate>
        )}
      </RestoreGate>
    </AppFrame>
  );
};

/** Names the server that receives the password. */
const Login = () => {
  const m = useAppMessages();
  const { instance } = useContestApp();
  const address = use(AddressContext);
  const takeLogin = use(LoginContext);
  return (
    <LoginView
      {...(takeLogin !== undefined &&
        isLoginTarget(address, location.hash) && { takeFilled: takeLogin })}
      footnote={isEmbedded ? undefined : <OriginalLink />}
      title={
        <>
          {m.signInOn} <span className="text-thm">{judgeHost(instance)}</span>
        </>
      }
    />
  );
};

const ShellError = () => {
  useFirstScreen("better-judge:failed", useRouteError());
  const takeLogin = use(LoginContext);
  useEffect(() => {
    takeLogin?.();
  }, [takeLogin]);
  return (
    <RouteError
      header={<HeaderBar contestId={undefined} siteLink={<OriginalLink isCompact />} />}
    />
  );
};

const createRouter = ({ contestId }: JudgeAddress) => {
  if (contestId !== undefined && location.hash === "") {
    history.replaceState(null, "", `#${contestHref.problem("", contestId)}`);
  }
  const router = createHashRouter(
    createContestRoutes({ layout: Shell, login: Login }).map((route) => ({
      ...route,
      ErrorBoundary: ShellError,
      // The page of the judge or its cover stays until the first screen is ready.
      HydrateFallback: () => null,
    })),
  );

  return router;
};

export const JudgeScreens = ({
  address,
  siteParticipant,
  takeLogin,
}: {
  readonly address: JudgeAddress;
  readonly siteParticipant?: SiteParticipant;
  readonly takeLogin?: () => Credentials | undefined;
}) => {
  const [screens, setScreens] = useState<{
    readonly accountRestore: AccountRestore;
    readonly firstScreen: () => JudgeAddress | undefined;
    readonly course: CoursePages;
    readonly app: ReturnType<typeof createJudgeApp>["app"];
    readonly router: ReturnType<typeof createRouter>;
  }>();
  useEffect(() => {
    const { accountRestore, app, course, dispose } = createJudgeApp(
      address.instance,
      siteParticipant,
    );
    if (takeLogin !== undefined) {
      onFirstAuthenticatedUser(app, takeLogin);
    }
    const router = createRouter(address);
    if (takeLogin !== undefined && !isLoginTarget(address, location.hash)) {
      takeLogin();
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect, @eslint-react/set-state-in-effect -- Only an effect can pair creating the app with disposing of it, also in Strict Mode.
    setScreens({ accountRestore, app, course, router, firstScreen: createOnce(address) });
    return () => {
      router.dispose();
      dispose();
    };
  }, [address, siteParticipant, takeLogin]);
  useEffect(installClassicScrollbarFade, []);
  useEffect(() => {
    if (!isEmbedded || screens === undefined) {
      return;
    }
    const controller = new AbortController();
    followPage(screens.router, controller.signal, address.instance.origin);
    return () => {
      controller.abort();
    };
  }, [screens, address.instance.origin]);
  if (screens === undefined) {
    return null;
  }
  const { accountRestore, app, course, router } = screens;
  return (
    <ContestAppProvider app={app} router={routerAdapter}>
      <AddressContext value={address}>
        <CourseContext value={course}>
          <LoginContext value={takeLogin}>
            <RestoreContext value={accountRestore}>
              <FirstScreenContext value={screens.firstScreen}>
                <RouterProvider router={router} />
              </FirstScreenContext>
            </RestoreContext>
          </LoginContext>
        </CourseContext>
      </AddressContext>
    </ContestAppProvider>
  );
};
