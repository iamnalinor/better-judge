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
import { decodeLogin, useLoginAsDisplayName } from "./decode/login.ts";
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
  /** Defer problem details, standings and clarifications until contest entry. */
  readonly shouldDeferAccountDiscovery?: boolean;
  /** Skip legacy standings discovery and reads when the host supplies its own results. */
  readonly shouldSkipStandings?: (instance: InstanceRef) => boolean;
  readonly accountSnapshots?: EjudgeAccountSnapshots;
  /** Resolve the registration endpoint on the same origin. Defaults to the new-register sibling. */
  readonly registrationPath?: (instance: InstanceRef) => string | undefined;
  readonly rememberSession?: (snapshot: EjudgeSessionSnapshot) => void;
};

const participantLogin = async (
  api: ReturnType<typeof client>,
  { contestId, credentials }: { contestId: string; credentials: Credentials },
  signal?: AbortSignal,
) =>
  await api.json(
    {
      action: "login-json",
      params: {
        contest_id: numericId(contestId),
        login: credentials.login,
        password: credentials.password,
      },
    },
    (reply) => decodeLogin(reply.result, contestId),
    signal,
  );

const participantSessions = (
  connection: ReturnType<typeof instanceProfiles>["connection"],
  { logger, rememberSession, shouldSkipStandings }: ProviderOptions,
) => {
  const available: AvailabilityCache = new Map();
  type OpenContestOptions = {
    signal: AbortSignal | undefined;
    shouldDeferDiscovery?: boolean;
    resolveUser?: NonNullable<Parameters<typeof openSession>[0]["resolveUser"]>;
    accountContestTitle?: string;
    restoring?: boolean;
  };
  const openContest = async (
    snapshot: EjudgeSessionSnapshot,
    {
      signal,
      shouldDeferDiscovery = false,
      resolveUser,
      accountContestTitle,
      restoring = false,
    }: OpenContestOptions,
  ): Promise<EjudgeSession> => {
    const { ref, user, pair } = snapshot;
    const session = await openSession(
      {
        ...connection(ref.instance),
        skipStandings: shouldSkipStandings?.(ref.instance) === true,
        ref,
        user,
        available,
        shouldDeferDiscovery,
        ...(resolveUser !== undefined && { resolveUser }),
        ...(accountContestTitle !== undefined && { accountContestTitle }),
        restoring,
      },
      pair,
      signal,
    );
    if (!restoring) {
      rememberSession?.({ ...snapshot, user: session.user });
      logger?.debug("eJudge participant session opened");
    }
    return session;
  };
  const restoreSession: EjudgeProvider["restoreSession"] = async (snapshot, signal) =>
    await openContest(
      { ...snapshot, user: useLoginAsDisplayName(snapshot.user) },
      { signal, restoring: true },
    );
  const login: EjudgeProvider["login"] = async (ref, credentials, signal) => {
    const { user, pair } = await participantLogin(
      client(connection(ref.instance)),
      { contestId: ref.contestId, credentials },
      signal,
    );
    return await openContest({ ref, user, pair }, { signal });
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
      openContest: async (snapshot, { signal, resolveUser, contestTitle }) =>
        await openContest(snapshot, {
          signal,
          resolveUser,
          ...(contestTitle !== undefined && { accountContestTitle: contestTitle }),
          shouldDeferDiscovery: options.shouldDeferAccountDiscovery ?? false,
        }),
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
