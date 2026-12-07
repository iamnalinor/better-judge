import "./styles.css";

import { StrictMode, useEffect, useMemo, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";

import { withAdapters } from "@better-judge/contract";
import { createEjudgeProvider } from "@better-judge/provider-ejudge";
import {
  ContestAppProvider,
  contestQueryKeys,
  createContestApp,
  createDefaultQueryClient,
} from "@better-judge/ui";
import { createContestRoutes, reactRouterAdapter } from "@better-judge/ui/react-router";

import { createMockAppShell } from "./app-shell.tsx";
import { createDevAdapters } from "./dev-adapter.ts";
import { createDevRunner } from "./dev-runner.ts";
import { createDevTweaksStore } from "./dev-tweaks.ts";
import { createFaultTransport } from "./fault-transport.ts";
import { createFetchTransport } from "./fetch-transport.ts";

const tweaksStore = createDevTweaksStore();
const baseTransport = createFetchTransport();
const transport = createFaultTransport(baseTransport, tweaksStore);
const rawProvider = createEjudgeProvider({ transport });
const { adapters, registry } = createDevAdapters(rawProvider, tweaksStore);
const provider = withAdapters(rawProvider, adapters);
const devRunner = createDevRunner(tweaksStore);
const queryClient = createDefaultQueryClient();

const contestInstance = {
  origin: globalThis.location.origin,
  entryPath: "/ejudge/cgi-bin/new-client",
} as const;

const baseApp = createContestApp({
  provider,
  instance: contestInstance,
  runner: devRunner,
  queryClient,
});

const router = createBrowserRouter(
  createContestRoutes({
    layout: createMockAppShell(tweaksStore),
  }),
);
const routerAdapter = reactRouterAdapter();

const MockAppRoot = () => {
  const tweaks = useSyncExternalStore(tweaksStore.subscribe, tweaksStore.getSnapshot);

  useEffect(() => {
    for (const rawSession of registry.activeRawSessions()) {
      baseApp.setSession(registry.decorate(rawSession));
    }
    baseApp.connection.checkNow();
    void queryClient.invalidateQueries({ queryKey: contestQueryKeys.all });
  }, [
    tweaks.offline,
    tweaks.features.catalog,
    tweaks.features.standings,
    tweaks.features.deadlines,
    tweaks.features.variant,
    tweaks.protocolDepthOverride,
    tweaks.verdictOverride,
  ]);

  const reactiveApp = useMemo(() => {
    const { runner: _unused, ...withoutRunner } = baseApp;
    return tweaks.localRunMode === "off" ? withoutRunner : { ...withoutRunner, runner: devRunner };
  }, [tweaks.localRunMode]);

  return (
    <ContestAppProvider app={reactiveApp} router={routerAdapter}>
      <RouterProvider router={router} />
    </ContestAppProvider>
  );
};

const rootEl = document.querySelector("#root");
if (rootEl === null) {
  throw new Error("Root container #root not found");
}

createRoot(rootEl).render(
  <StrictMode>
    <MockAppRoot />
  </StrictMode>,
);
