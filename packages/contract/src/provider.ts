import type { Credentials } from "./credentials.ts";
import type { ContestSummary } from "./models/contest.ts";
import type { UserIdentity } from "./models/identity.ts";
import type { ContestRef, InstanceRef } from "./refs.ts";
import type { ContestCatalogFeature, ContestSession, RetryCatalogStatus } from "./session.ts";

export type InstanceInfo = {
  readonly instance: InstanceRef;
  readonly title?: string;
};

/** How an authenticated instance opens one contest session. */
export type EnterOptions = {
  readonly signal?: AbortSignal;
  /** The catalog's rule for the status read that opening performs. */
  readonly retryCatalogStatus?: RetryCatalogStatus;
};

/** An authenticated instance can open contest sessions without the user's password. */
export type AccountSession = {
  readonly user: UserIdentity;
  readonly catalog: ContestCatalogFeature;
  readonly enter: (contestId: string, options?: EnterOptions) => Promise<ContestSession>;
  readonly logout: (signal?: AbortSignal) => Promise<void>;
};

export type AccountAccess = {
  readonly login: (
    instance: InstanceRef,
    credentials: Credentials,
    signal?: AbortSignal,
  ) => Promise<AccountSession>;
  readonly restore?: (
    instance: InstanceRef,
    signal?: AbortSignal,
  ) => Promise<AccountSession | undefined>;
};

export type ContestProvider = {
  readonly kind: string;
  readonly account?: AccountAccess;
  /** Resolve availability per instance, including before login. Only a present result can load a list. */
  readonly catalog?: (
    instance: InstanceRef,
    signal?: AbortSignal,
  ) => Promise<ContestCatalogFeature | undefined>;
  readonly probe: (instance: InstanceRef, signal?: AbortSignal) => Promise<InstanceInfo>;
  readonly contestInfo: (ref: ContestRef, signal?: AbortSignal) => Promise<ContestSummary>;
  readonly login: (
    ref: ContestRef,
    credentials: Credentials,
    signal?: AbortSignal,
  ) => Promise<ContestSession>;
  readonly restore?: (ref: ContestRef, signal?: AbortSignal) => Promise<ContestSession | undefined>;
};
