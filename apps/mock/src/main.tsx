import "./styles.css";

import { StrictMode, useEffect, useMemo, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";

import { createSilentReauth, passwordCredentialStore } from "@better-judge/auth";
import { isProviderError, providerError, withAdapters } from "@better-judge/contract";
import {
  ContestAppProvider,
  contestQueryKeys,
  createContestApp,
  createDefaultQueryClient,
} from "@better-judge/ui";

import { AppShellError, createMockAppShell } from "./app-shell.tsx";
import { createDevAdapters, DEFAULT_DEV_CONTEST_ID } from "./dev-adapter.ts";
import { createDevCaptcha, DevCaptchaDialog } from "./dev-captcha.tsx";
import { createDevRunner } from "./dev-runner.ts";
import { createDevTweaksStore } from "./dev-tweaks.ts";
import { createFaultTransport } from "./fault-transport.ts";
import { createFetchTransport } from "./fetch-transport.ts";
import { createLazyEjudgeProvider } from "./lazy-ejudge-provider.ts";
import { acceptedSessions } from "./live/accepted-sessions.ts";
import { createLazyLiveRunner } from "./live/lazy-runner.ts";
import { seedSession } from "./live/seed-session.ts";
import { liveTarget } from "./live/target.ts";
import { createMockRoutes, mockRouterAdapter } from "./mock-routes.tsx";
import { createSavedSessions } from "./saved-sessions.ts";
import { installClassicScrollbarFade } from "./scrollbar-fade.ts";

const contestInstance = {
  origin: globalThis.location.origin,
  entryPath:
    liveTarget === undefined
      ? "/ejudge/cgi-bin/new-client"
      : `/ejudge/${liveTarget}/cgi-bin/new-client`,
} as const;
const savedSessions = createSavedSessions(contestInstance);
const tweaksStore = createDevTweaksStore();
const captcha = createDevCaptcha();
const baseTransport = createFetchTransport();
const transport =
  liveTarget === undefined ? createFaultTransport(baseTransport, tweaksStore) : baseTransport;
const snapshots = acceptedSessions(savedSessions.remember);
const rawProvider = createLazyEjudgeProvider({
  transport,
  rememberSession: (snapshot) => {
    snapshots.stage(snapshot);
  },
});
const { adapters, registry } = createDevAdapters(rawProvider, tweaksStore, isBjLocalSeed);
const { catalog: _catalog, ...devProvider } = rawProvider;
const provider =
  liveTarget === undefined
    ? withAdapters(devProvider, adapters)
    : withAdapters(rawProvider, [
        {
          id: "seed-languages",
          matches: () => true,
          decorate: seedSession,
        },
      ]);
const credentials = passwordCredentialStore();
const devRunner = createDevRunner(tweaksStore);
const queryClient = createDefaultQueryClient();

const baseApp = createContestApp({
  provider,
  instance: contestInstance,
  runner:
    liveTarget === undefined
      ? devRunner
      : createLazyLiveRunner(async () => {
          const { createRunner } = await import("@better-judge/runner");
          return createRunner({ assetsBaseUrl: `${import.meta.env.BASE_URL}bj/runner/` });
        }),
  credentials,
  ...(liveTarget !== undefined && {
    onSessionExpired: createSilentReauth({ provider, credentials }),
  }),
  defaultContestId: DEFAULT_DEV_CONTEST_ID,
  queryClient,
});
snapshots.observe(baseApp);
const app = {
  ...baseApp,
  login: async (...[ref, credentials, signal]: Parameters<typeof baseApp.login>) => {
    const { authFault, offline } = tweaksStore.getSnapshot();
    if (!offline && authFault === "captcha" && !(await captcha.check(signal))) {
      throw new DOMException("Login cancelled", "AbortError");
    }
    return await baseApp.login(ref, credentials, signal);
  },
  logout: async (...[ref, signal]: Parameters<typeof baseApp.logout>) => {
    savedSessions.clear(ref);
    await baseApp.logout(ref, signal);
  },
  logoutAll: async (signal?: AbortSignal) => {
    savedSessions.clear();
    await baseApp.logoutAll(signal);
  },
};

const router = createBrowserRouter(
  createMockRoutes(createMockAppShell(tweaksStore), AppShellError),
);

const Workbench = () => {
  const tweaks = useSyncExternalStore(tweaksStore.subscribe, tweaksStore.getSnapshot);

  useEffect(() => {
    let locationKey = router.state.location.key;
    return router.subscribe(({ location }) => {
      if (location.key === locationKey) {
        return;
      }
      locationKey = location.key;
      captcha.complete(false);
    });
  }, []);

  useEffect(() => {
    if (tweaks.offline) {
      baseApp.connection.reportNetworkError(
        providerError({ kind: "offline", retryable: true }, null),
      );
      return;
    }
    if (baseApp.connection.getSnapshot() === "online") {
      return;
    }
    baseApp.connection.checkNow();
  }, [tweaks.offline]);

  useEffect(() => {
    for (const rawSession of registry.activeRawSessions()) {
      if (baseApp.getSession(rawSession.ref)?.user.id === rawSession.user.id) {
        baseApp.setSession(registry.decorate(rawSession));
      }
    }
    void queryClient.invalidateQueries({ queryKey: contestQueryKeys.all });
  }, [
    tweaks.offline,
    tweaks.features.catalog,
    tweaks.features.demoStandings,
    tweaks.features.deadlines,
    tweaks.features.variant,
    tweaks.protocolDepthOverride,
    tweaks.verdictOverride,
  ]);

  const reactiveApp = useMemo(() => {
    const { runner: _unused, ...withoutRunner } = app;
    return tweaks.localRunMode === "off" ? withoutRunner : { ...withoutRunner, runner: devRunner };
  }, [tweaks.localRunMode]);

  return (
    <ContestAppProvider app={reactiveApp} router={mockRouterAdapter}>
      <RouterProvider router={router} />
      <DevCaptchaDialog captcha={captcha} />
    </ContestAppProvider>
  );
};

const MockAppRoot = () => {
  useEffect(installClassicScrollbarFade, []);
  return liveTarget === undefined ? (
    <Workbench />
  ) : (
    <ContestAppProvider app={app} router={mockRouterAdapter}>
      <RouterProvider router={router} />
    </ContestAppProvider>
  );
};

const rootEl = document.querySelector("#root");
if (rootEl === null) {
  throw new Error("Root container #root not found");
}

const restoreSavedSessions = async (): Promise<void> => {
  const signal = AbortSignal.timeout(6000);
  await Promise.all(
    savedSessions.load().map(async (snapshot) => {
      try {
        const session = await rawProvider.restoreSession(snapshot, signal);
        baseApp.setSession(
          liveTarget === undefined ? registry.register(session) : seedSession(session),
        );
      } catch (error) {
        if (isProviderError(error) && error.kind === "sessionExpired") {
          savedSessions.forgetExpired(snapshot);
        }
      }
    }),
  );
};

const root = createRoot(rootEl);
void restoreSavedSessions().then(() => {
  root.render(
    <StrictMode>
      <MockAppRoot />
    </StrictMode>,
  );
});
