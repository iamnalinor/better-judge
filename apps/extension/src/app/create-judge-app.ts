import { browser } from "@wxt-dev/browser";

import { createHseAdapter } from "@better-judge/adapters";
import { type InstanceRef, withAdapters } from "@better-judge/contract";
import { createEjudgeProvider } from "@better-judge/provider-ejudge";
import { createRunner } from "@better-judge/runner";
import { createExtTransport } from "@better-judge/transport-ext";
import { type ContestApp, createContestApp } from "@better-judge/ui";

/**
Wires the participant app to a judge. It gets no credential store and no session snapshots, so the
password, SID and EJSID stay in the memory of this page and disappear with it.
*/
export const createJudgeApp = (
  instance: InstanceRef,
): { readonly app: ContestApp; readonly dispose: () => void } => {
  const transport = createExtTransport({ api: browser, extensionOrigin: location.origin });
  const runner = createRunner({ assetsBaseUrl: browser.runtime.getURL("/bj/runner/") });
  const app = createContestApp({
    provider: withAdapters(createEjudgeProvider({ transport }), [createHseAdapter()]),
    instance,
    runner,
  });
  return {
    app,
    dispose: () => {
      app.dispose();
      app.queryClient.clear();
      runner.dispose();
    },
  };
};
