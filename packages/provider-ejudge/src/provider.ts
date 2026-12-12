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

import { accountAccess, type EjudgeAccountSnapshots } from "./account.ts";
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

type EjudgeProvider = Omit<AdaptableProvider, "account" | "catalog" | "login" | "probe"> & {
  readonly account: NonNullable<AdaptableProvider["account"]>;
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

type ProviderOptions = {
  readonly transport: Transport;
  readonly logger?: Logger;
  /** Read official problem details on demand and defer legacy pages until contest entry. */
  readonly shouldDeferAccountDiscovery?: boolean;
  /** Skip legacy standings discovery and reads when the host supplies its own results. */
  readonly shouldSkipStandings?: (instance: InstanceRef) => boolean;
  readonly accountSnapshots?: EjudgeAccountSnapshots;
  /** Resolve the registration endpoint on the same origin. Defaults to the new-register sibling. */
  readonly registrationPath?: (instance: InstanceRef) => string | undefined;
  readonly rememberSession?: (snapshot: EjudgeSessionSnapshot) => void;
};

const participantSessions = (
  connection: ReturnType<typeof instanceProfiles>["connection"],
  { logger, rememberSession, shouldSkipStandings }: ProviderOptions,
) => {
  const available: AvailabilityCache = new Map();
  const standingsOptions = (instance: InstanceRef) => ({
    skipStandings: shouldSkipStandings?.(instance) === true,
  });
  const openContest = async (
    snapshot: EjudgeSessionSnapshot,
    signal?: AbortSignal,
    shouldDeferDiscovery = false,
  ): Promise<EjudgeSession> => {
    const { ref, user, pair } = snapshot;
    const session = await openSession(
      {
        ...connection(ref.instance),
        ...standingsOptions(ref.instance),
        ref,
        user,
        available,
        shouldDeferDiscovery,
      },
      pair,
      signal,
    );
    rememberSession?.(snapshot);
    logger?.debug("eJudge participant session opened");
    return session;
  };
  const restoreSession: EjudgeProvider["restoreSession"] = async ({ ref, user, pair }, signal) =>
    await openSession(
      {
        ...connection(ref.instance),
        ...standingsOptions(ref.instance),
        ref,
        user,
        available,
        restoring: true,
      },
      pair,
      signal,
    );
  const login: EjudgeProvider["login"] = async (ref, credentials, signal) => {
    const { user, pair } = await client(connection(ref.instance)).json(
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
    return await openContest({ ref, user, pair }, signal);
  };
  return { openContest, restoreSession, login };
};

export function createEjudgeProvider(options: ProviderOptions): EjudgeProvider {
  const { transport, accountSnapshots, registrationPath } = options;
  const { connection, profile, probeInstance } = instanceProfiles(transport);
  const { openContest, ...sessions } = participantSessions(connection, options);
  return {
    kind: "ejudge",
    account: accountAccess({
      connection,
      openContest: async (snapshot, signal) =>
        await openContest(snapshot, signal, options.shouldDeferAccountDiscovery),
      ...(accountSnapshots !== undefined && { snapshots: accountSnapshots }),
      ...(registrationPath !== undefined && { registrationPath }),
    }),
    transport,
    profile,
    ...sessions,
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
  };
}
