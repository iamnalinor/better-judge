import type { Transport } from "@better-judge/contract";

import { createExtTransport, type ExtensionApi } from "@better-judge/transport-ext";

import {
  type ExtensionConfig,
  type Outcome,
  type PageReport,
  type Scenario,
  SUBMISSION,
} from "./scenario.ts";

type TestApi = ExtensionApi & {
  readonly tabs: { readonly create: (tab: { url: string }) => Promise<unknown> };
  readonly privacy?: {
    readonly network: {
      readonly networkPredictionEnabled: {
        readonly set: (setting: { value: boolean }) => Promise<unknown>;
      };
    };
  };
};

const scope = globalThis as unknown as {
  readonly browser?: TestApi;
  readonly chrome: TestApi;
};
const api = scope.browser ?? scope.chrome;
const extensionOrigin = location.origin;
const guarded = createExtTransport({ api, extensionOrigin });
// The control group: everything except the rule is the production transport.
const unguarded = createExtTransport({
  extensionOrigin,
  api: {
    permissions: api.permissions,
    declarativeNetRequest: {
      updateSessionRules: async () => {
        await Promise.resolve();
      },
    },
  },
});

const outcome = async (work: Promise<{ readonly status: number }>): Promise<Outcome> => {
  try {
    return { status: (await work).status };
  } catch (error) {
    const { name, kind, code, uiDiagnostic } = error as Error & Outcome;
    return {
      name,
      ...(kind !== undefined && { kind }),
      ...(code !== undefined && { code }),
      ...(uiDiagnostic !== undefined && { uiDiagnostic }),
    };
  }
};

const submit = async (transport: Transport, url: string): Promise<Outcome> =>
  await outcome(transport.send({ method: "POST", url, body: new URLSearchParams(SUBMISSION) }));

const runScenario = async ({ origin, hasRule, reads }: Scenario): Promise<Outcome> => {
  const transport = hasRule ? guarded : unguarded;
  await Promise.all(
    Array.from({ length: reads }, async (_, index) => {
      const url = `${origin}/read?${index}`;
      const reply = await transport.send({ method: "GET", url, isReadOnly: true });
      await reply.text();
    }),
  );
  return await submit(transport, `${origin}/drop`);
};

const checkPlainServer = async (origin: string): Promise<Readonly<Record<string, unknown>>> => {
  const binary = await guarded.send({ method: "GET", url: `${origin}/binary?SID=0011#x` });
  const caller = new AbortController();
  const cancelled = outcome(
    guarded.send({ method: "GET", url: `${origin}/partial` }, caller.signal),
  );
  setTimeout(() => {
    caller.abort();
  }, 500);
  return {
    binaryUrl: binary.url,
    binary: [...(await binary.bytes())],
    redirect: await submit(guarded, `${origin}/redirect`),
    timeout: await outcome(
      guarded.send({ method: "GET", url: `${origin}/partial`, timeoutMs: 500 }),
    ),
    cancelled: await cancelled,
  };
};

const run = async (config: ExtensionConfig): Promise<PageReport> => {
  if (config.isPredictionDisabled) {
    await api.privacy?.network.networkPredictionEnabled.set({ value: false });
  }
  // Sequential: the very first scenario also covers a browser that has no rules yet.
  const submissions: Record<string, Outcome> = {};
  for (const scenario of config.scenarios) {
    submissions[scenario.name] = await runScenario(scenario);
  }
  const plain = await checkPlainServer(config.plainOrigin);
  // An ordinary page of the same server must keep its own connection handling.
  await api.tabs.create({ url: `${config.plainOrigin}/page` });
  return {
    submissions,
    checks: { ...plain, foreign: await submit(guarded, `${config.foreignOrigin}/drop`) },
  };
};

const config = (await (await fetch("config.json")).json()) as ExtensionConfig;
let report: PageReport;
try {
  report = await run(config);
} catch (error) {
  report = { error: JSON.stringify([String(error), error]), submissions: {}, checks: {} };
}
await fetch(config.resultUrl, { method: "POST", body: JSON.stringify(report) });
