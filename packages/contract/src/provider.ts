import type { Credentials } from "./credentials.ts";
import type { ContestSummary } from "./models/contest.ts";
import type { ContestRef, InstanceRef } from "./refs.ts";
import type { ContestCatalogFeature, ContestSession } from "./session.ts";

export type InstanceInfo = {
  readonly instance: InstanceRef;
  readonly title?: string;
};

export type ContestProvider = {
  readonly kind: string;
  /** Resolve availability per instance, including before login. Only a present result can load a list. */
  readonly catalog?: (
    instance: InstanceRef,
    signal?: AbortSignal,
  ) => Promise<ContestCatalogFeature | undefined>;
  readonly probe: (instance: InstanceRef, signal?: AbortSignal) => Promise<InstanceInfo>;
  readonly contestInfo: (ref: ContestRef, signal?: AbortSignal) => Promise<ContestSummary>;
  readonly login: (
    ref: ContestRef,
    credentials?: Credentials,
    signal?: AbortSignal,
  ) => Promise<ContestSession>;
};
