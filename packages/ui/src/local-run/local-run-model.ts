import type {
  Language,
  LocalTest,
  ResourceLimits,
  Runner,
  SampleTest,
} from "@better-judge/contract";

/**
Conservative built-in fallback limits used only when neither problem limits nor the contest
default profile specify a field (1 s CPU time, 64 MiB memory).
*/
export const DEFAULT_LOCAL_LIMITS: Required<ResourceLimits> = {
  timeMs: 1000,
  memoryBytes: 64 * 1024 * 1024,
};

export const LOCAL_RUN_APPROXIMATION_NOTE =
  "Локальная проверка приблизительна: в WASM32 sizeof(long) = 4 (на сервере Linux x86-64 — 8), код выполняется медленнее, а таймеры грубее. Окончательный вердикт даёт проверяющая система.";

export const LOCAL_RUN_UNKNOWN_TOOLCHAIN_NOTE =
  "Профиль по умолчанию: компилятор контеста не распознан";

/** True when a runner exists and supports the selected contest language's toolchain family. */
export const isLanguageLocallyRunnable = (
  runner: Runner | undefined,
  language: Language | undefined,
): boolean =>
  runner !== undefined &&
  language?.toolchain !== undefined &&
  runner.families.includes(language.toolchain.family);

/**
Resolves effective local run limits field-by-field:
problem limits -> contest defaultLimits -> conservative built-in DEFAULT_LOCAL_LIMITS.
*/
export const resolveLimits = (options?: {
  readonly limits?: ResourceLimits;
  readonly defaultLimits?: ResourceLimits;
}): Required<ResourceLimits> => {
  const { defaultLimits = {}, limits = {} } = options ?? {};
  return {
    timeMs: limits.timeMs ?? defaultLimits.timeMs ?? DEFAULT_LOCAL_LIMITS.timeMs,
    memoryBytes:
      limits.memoryBytes ?? defaultLimits.memoryBytes ?? DEFAULT_LOCAL_LIMITS.memoryBytes,
  };
};

/** Converts statement samples to LocalTest items while preserving expected: "" vs undefined. */
export const buildSampleTests = (samples: readonly SampleTest[]): readonly LocalTest[] =>
  samples.map((sample, index) => ({
    id: `sample-${index + 1}`,
    input: sample.input,
    ...(sample.expected !== undefined && { expected: sample.expected }),
  }));

/** Keep the expected text in the draft only while a crash is expected. */
export const prepareLocalTest = (test: LocalTest): LocalTest =>
  test.expectCrash === true ? { id: test.id, input: test.input, expectCrash: true } : test;

/** Builds a single custom LocalTest, strictly distinguishing expected: "" from undefined. */
export const buildCustomTest = (input: string, expected: string | undefined): LocalTest => ({
  id: "custom",
  input,
  ...(expected !== undefined && { expected }),
});

export const formatTestLabel = (index: number): string => `Тест ${index + 1}`;

export const isAbortError = (error: unknown): boolean =>
  (error instanceof DOMException && error.name === "AbortError") ||
  (error instanceof Error && error.name === "AbortError");
