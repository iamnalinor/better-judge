import "./styles.css";

import { StrictMode, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";

import type { EjudgeAccountSnapshot, EjudgeSessionSnapshot } from "@better-judge/provider-ejudge";

import { LanguageProvider } from "@better-judge/app-shell";
import { passwordCredentialStore } from "@better-judge/auth";
import {
  isProviderError,
  type Locale,
  providerError,
  providerFailureForUi,
  type UserIdentity,
  withAdapters,
} from "@better-judge/contract";
import {
  ContestAppProvider,
  contestQueryKeys,
  createContestApp,
  createDefaultQueryClient,
  installClassicScrollbarFade,
} from "@better-judge/ui";
import { createContestRoutes } from "@better-judge/ui/react-router";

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
import { standRouter } from "./live/stand-router.tsx";
import { liveTarget } from "./live/target.ts";
import { mockLocaleFromEvent, readMockLocale, writeMockLocale } from "./mock-locale.ts";
import { createSavedAccount, createSavedSessions } from "./saved-sessions.ts";

const contestInstance = {
  origin: globalThis.location.origin,
  entryPath:
    liveTarget === undefined
      ? "/ejudge/cgi-bin/new-client"
      : `/ejudge/${liveTarget}/cgi-bin/new-client`,
} as const;
const savedSessions = createSavedSessions(
  contestInstance,
  liveTarget === undefined ? "localStorage" : "sessionStorage",
);
const savedAccount = createSavedAccount(contestInstance);
const stagedAccounts = new WeakMap<UserIdentity, EjudgeAccountSnapshot>();
const tweaksStore = createDevTweaksStore();
const captcha = createDevCaptcha();
const baseTransport = createFetchTransport();
const transport =
  liveTarget === undefined ? createFaultTransport(baseTransport, tweaksStore) : baseTransport;
const snapshots = acceptedSessions(savedSessions.remember);
const rawProvider = createLazyEjudgeProvider({
  transport,
  ...(liveTarget !== undefined && {
    accountSnapshots: {
      load: savedAccount.load,
      forget: savedAccount.forget,
      stage: (snapshot) => {
        stagedAccounts.set(snapshot.user, snapshot);
      },
    },
  }),
  rememberSession: (snapshot) => {
    snapshots.stage(snapshot);
  },
});
const { adapters, registry } = createDevAdapters(rawProvider, tweaksStore, isBjLocalSeed);
const { account: _account, catalog: _catalog, ...devProvider } = rawProvider;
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
  ...(liveTarget === undefined && { credentials }),
  defaultContestId: DEFAULT_DEV_CONTEST_ID,
  queryClient,
});
snapshots.observe(baseApp);
const observeAcceptedAccount = () => {
  let accepted: undefined | UserIdentity;
  return baseApp.subscribeSessions(() => {
    const user = baseApp.account?.getUser();
    if (accepted !== undefined && user !== accepted) {
      savedSessions.clear();
    }
    accepted = user;
    if (user === undefined) {
      return;
    }
    const snapshot = stagedAccounts.get(user);
    if (snapshot === undefined) {
      return;
    }

    stagedAccounts.delete(user);
    savedAccount.remember(snapshot);
  });
};
observeAcceptedAccount();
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
    <ContestAppProvider app={reactiveApp} router={standRouter}>
      <RouterProvider router={router} />
      <DevCaptchaDialog captcha={captcha} />
    </ContestAppProvider>
  );
};

const MockLanguage = () => {
  const [locale, setLocale] = useState<Locale>(readMockLocale);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      const next = mockLocaleFromEvent(event);
      if (next !== undefined) {
        setLocale(next);
      }
    };
    globalThis.addEventListener("storage", sync);
    return () => {
      globalThis.removeEventListener("storage", sync);
    };
  }, []);
  return (
    <LanguageProvider
      locale={locale}
      onChange={(value) => {
        setLocale(value);
        writeMockLocale(value);
      }}
    >
      <MockAppRoot />
    </LanguageProvider>
  );
};
const MockAppRoot = () => {
  useEffect(installClassicScrollbarFade, []);
  return liveTarget === undefined ? (
    <Workbench />
  ) : (
    <ContestAppProvider app={app} router={standRouter}>
      <RouterProvider router={router} />
    </ContestAppProvider>
  );
};

const rootEl = document.querySelector("#root");
if (rootEl === null) {
  throw new Error("Root container #root not found");
}

const restoreAccount = async (
  account: NonNullable<typeof baseApp.account>,
  signal: AbortSignal,
): Promise<Error | null> => {
  try {
    await account.restore(signal);
  } catch (error) {
    baseApp.connection.reportNetworkError(error);
    return providerFailureForUi(error);
  }
  if (account.getUser() === undefined) {
    savedSessions.clear();
  }
  return null;
};

const restoreChild = async (snapshot: EjudgeSessionSnapshot, signal: AbortSignal) => {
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
};

const hasSavedAccount = baseApp.account !== undefined && savedAccount.load() !== undefined;
const restoreSavedSessions = async (): Promise<Error | null> => {
  const signal = AbortSignal.timeout(6000);
  if (baseApp.account !== undefined) {
    // Account routes reuse the child prepared during restore and open other contests on demand.
    return hasSavedAccount ? await restoreAccount(baseApp.account, signal) : null;
  }
  for (const snapshot of savedSessions.load()) {
    await restoreChild(snapshot, signal);
  }
  return null;
};

const savedSessionRestore = restoreSavedSessions();
const router = createBrowserRouter(
  createContestRoutes({
    layout: createMockAppShell(tweaksStore, false, restoreSavedSessions),
  }).map((route) => ({
    ...route,
    ErrorBoundary: AppShellError,
    ...(hasSavedAccount && {
      HydrateFallback: createMockAppShell(tweaksStore, true),
      loader: async () => await savedSessionRestore,
      shouldRevalidate: () => false,
    }),
  })),
);
const root = createRoot(rootEl);
const render = () => {
  root.render(
    <StrictMode>
      <MockLanguage />
    </StrictMode>,
  );
};
if (hasSavedAccount) {
  render();
} else {
  const renderAfterRestore = async (): Promise<void> => {
    await savedSessionRestore;
    render();
  };
  void renderAfterRestore();
}
