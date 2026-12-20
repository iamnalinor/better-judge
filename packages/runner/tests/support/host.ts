import {
  type LanguageFamily,
  languageId,
  type LocalCompileOptions,
  type LocalTest,
  type ResourceLimits,
} from "@better-judge/contract";
import { createRunner } from "@better-judge/runner";

function host() {
  type BrowserJob = {
    family: LanguageFamily;
    source: string;
    tests: LocalTest[];
    limits?: Required<ResourceLimits>;
    kind?: string;
    version?: string;
    compileOptions?: LocalCompileOptions;
  };
  let phaseToAbort = "";
  const timing = { phase: "load", compileMs: 0, compilations: 0 };
  const runner = createRunner({
    assetsBaseUrl: "/assets/",
    logger: {
      warn: () => undefined,
      error: () => undefined,
      debug: (phase, fields) => {
        timing.phase = phase;
        if (phase === phaseToAbort) {
          const controller = active;
          setTimeout(() => {
            controller.abort();
          }, 30);
        }
        if (typeof fields?.["compileMs"] !== "number") {
          return;
        }
        timing.compilations++;
        timing.compileMs = fields["compileMs"];
      },
    },
  });
  let active = new AbortController();
  return {
    timing,
    cancelDuring: (phase: string) => {
      phaseToAbort = phase;
    },
    dispose: runner.dispose,
    preload: async (family: LanguageFamily) => {
      await runner.preload(family);
    },
    abort: () => {
      active.abort();
    },
    run: async ({
      family,
      source,
      tests,
      limits,
      kind = "unknown",
      version = "0",
      compileOptions,
    }: BrowserJob) => {
      timing.phase = "load";
      active = new AbortController();
      const language = {
        id: languageId("local"),
        name: family,
        shortName: family,
        toolchain: { family, kind, version },
      };
      return await runner.run(
        {
          language,
          source,
          tests,
          ...(compileOptions !== undefined && { compileOptions }),
          limits: limits ?? { timeMs: 2000, memoryBytes: 64 * 1024 * 1024 },
        },
        active.signal,
      );
    },
  };
}
declare global {
  // eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- Window declaration merging types the browser harness.
  interface Window {
    judge: ReturnType<typeof host>;
  }
}
globalThis.window.judge = host();
