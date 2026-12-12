import type {
  AdaptableProvider,
  ContestRef,
  Credentials,
  InstanceRef,
  Logger,
  Transport,
  UserIdentity,
} from "@better-judge/contract";

import type { AvailabilityCache } from "./legacy/availability.ts";

import { client, type SessionPair } from "./client/ejudge-client.ts";
import { entryUrl, numericId } from "./client/validation.ts";
import { decodeLogin } from "./decode/login.ts";
import { contestCatalog } from "./legacy/contest-catalog.ts";
import { initialProfile, type InstanceProfile, type Observe } from "./profile/instance-profile.ts";
import { contestInfo, probe } from "./profile/probe.ts";
import { type EjudgeSession, openSession } from "./session/ejudge-session.ts";

export type EjudgeSessionSnapshot = {
  readonly ref: ContestRef;
  readonly user: UserIdentity;
  readonly pair: SessionPair;
};

type EjudgeProvider = Omit<AdaptableProvider, "catalog" | "login" | "probe"> & {
  /** Always callable: resolves to undefined when the instance hides its contest list. */
  readonly catalog: NonNullable<AdaptableProvider["catalog"]>;
  readonly login: (
    ref: ContestRef,
    credentials: Credentials,
    signal?: AbortSignal,
  ) => Promise<EjudgeSession>;
  readonly probe: (instance: InstanceRef, signal?: AbortSignal) => Promise<InstanceProfile>;
  readonly profile: (instance: InstanceRef) => InstanceProfile;
  readonly restoreSession: (
    snapshot: EjudgeSessionSnapshot,
    signal?: AbortSignal,
  ) => Promise<EjudgeSession>;
};

function instanceProfiles(transport: Transport) {
  let probeSequence = 0;
  const completedProbes = new Map<string, number>();
  const profiles = new Map<string, InstanceProfile>();
  const profile = (instance: InstanceRef) =>
    profiles.get(entryUrl(instance).href) ?? initialProfile(instance);
  const connection = (instance: InstanceRef) => {
    const key = entryUrl(instance).href;
    const observe: Observe = (field, value) =>
      profiles.set(key, { ...profile(instance), [field]: value });
    return { transport, instance, observe };
  };

  const probeInstance = async (instance: InstanceRef, signal?: AbortSignal) => {
    const ctx = connection(instance);
    const key = entryUrl(instance).href;
    const request = ++probeSequence;
    const evidence = await probe(client(ctx), instance, signal);
    if (request > (completedProbes.get(key) ?? 0)) {
      completedProbes.set(key, request);
      ctx.observe("contestList", evidence);
    }
    return profile(instance);
  };
  return { connection, profile, probeInstance };
}

export function createEjudgeProvider({
  transport,
  logger,
  rememberSession,
}: {
  readonly transport: Transport;
  readonly logger?: Logger;
  readonly rememberSession?: (snapshot: EjudgeSessionSnapshot) => void;
}): EjudgeProvider {
  const available: AvailabilityCache = new Map();
  const { connection, profile, probeInstance } = instanceProfiles(transport);
  return {
    kind: "ejudge",
    transport,
    profile,
    catalog: async (instance, signal) => {
      if (profile(instance).contestList === "unknown") {
        await probeInstance(instance, signal);
      }
      return profile(instance).contestList === "yes"
        ? contestCatalog(client(connection(instance)), instance)
        : undefined;
    },
    probe: probeInstance,
    contestInfo: async (ref, signal) =>
      await contestInfo(client(connection(ref.instance)), ref, signal),
    restoreSession: async ({ ref, user, pair }, signal) =>
      await openSession(
        { ...connection(ref.instance), ref, user, available, restoring: true },
        pair,
        signal,
      ),
    login: async (ref: ContestRef, credentials: Credentials, signal) => {
      const ctx = connection(ref.instance);
      const { user, pair } = await client(ctx).json(
        {
          action: "login-json",
          params: {
            contest_id: numericId(ref.contestId),
            login: credentials.login,
            password: credentials.password,
          },
        },
        (r) => decodeLogin(r.result, ref.contestId),
        signal,
      );
      const session = await openSession({ ...ctx, ref, user, available }, pair, signal);
      rememberSession?.({ ref, user, pair });
      logger?.debug("eJudge participant session opened");
      return session;
    },
  };
}
