import { providerError, type ProviderError } from "@better-judge/contract";

type Failure = Parameters<typeof providerError>[0];

export const failure = (kind: Failure["kind"], reason: string): ProviderError =>
  providerError(
    kind === "submitOutcomeUnknown"
      ? { kind, retryable: false }
      : { kind, retryable: kind === "offline" || kind === "timeout" || kind === "sessionExpired" },
    undefined,
    { reason },
  );
