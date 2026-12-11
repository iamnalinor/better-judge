import "./styles.css";

import { StrictMode, useEffect, useMemo, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";

import { isProviderError, providerError, withAdapters } from "@better-judge/contract";
import {
  ContestAppProvider,
  contestQueryKeys,
  createContestApp,
  createDefaultQueryClient,
} from "@better-judge/ui";

import { AppShellError, createMockAppShell } from "./app-shell.tsx";
import { browserCredentials } from "./browser-credentials.ts";
import { createDevAdapters, DEFAULT_DEV_CONTEST_ID } from "./dev-adapter.ts";
import { createDevCaptcha, DevCaptchaDialog } from "./dev-captcha.tsx";
import { createDevRunner } from "./dev-runner.ts";
import { createDevTweaksStore } from "./dev-tweaks.ts";
import { createFaultTransport } from "./fault-transport.ts";
import { createFetchTransport } from "./fetch-transport.ts";
import { createLazyEjudgeProvider } from "./lazy-ejudge-provider.ts";
import { createMockRoutes, mockRouterAdapter } from "./mock-routes.tsx";
import { createSavedSessions } from "./saved-sessions.ts";
import { installClassicScrollbarFade } from "./scrollbar-fade.ts";

const contestInstance = {
  origin: globalThis.location.origin,
  entryPath: "/ejudge/cgi-bin/new-client",
} as const;
const savedSessions = createSavedSessions(contestInstance);
const tweaksStore = createDevTweaksStore();
const captcha = createDevCaptcha();
const baseTransport = createFetchTransport();
const transport = createFaultTransport(baseTransport, tweaksStore);
const rawProvider = createLazyEjudgeProvider({
  transport,
  rememberSession: savedSessions.remember,
});
const { adapters, registry } = createDevAdapters(rawProvider, tweaksStore, isBjLocalSeed);
const provider = withAdapters(rawProvider, adapters);
const devRunner = createDevRunner(tweaksStore);
const queryClient = createDefaultQueryClient();

const baseApp = createContestApp({
  provider,
  instance: contestInstance,
  runner: devRunner,
  credentials: browserCredentials,
  defaultContestId: DEFAULT_DEV_CONTEST_ID,
  queryClient,
});
const app = {
  ...baseApp,
  login: async (...[ref, credentials, signal]: Parameters<typeof baseApp.login>) => {
    const { authFault, offline } = tweaksStore.getSnapshot();
    if (!offline && authFault === "captcha" && !(await captcha.check(signal))) {
      throw new DOMException("Login cancelled", "AbortError");
    }
    const user = await baseApp.login(ref, credentials, signal);
    void browserCredentials.store(credentials, signal);
    return user;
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

const MockAppRoot = () => {
  const tweaks = useSyncExternalStore(tweaksStore.subscribe, tweaksStore.getSnapshot);
  useEffect(installClassicScrollbarFade, []);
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
        baseApp.setSession(registry.register(session));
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
