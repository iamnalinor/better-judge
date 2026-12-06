import type {
  AdaptableProvider,
  ContestRef,
  Credentials,
  InstanceRef,
  Logger,
  Transport,
} from "@better-judge/contract";

import type { AvailabilityCache } from "./legacy/standings.ts";

import { client } from "./client/ejudge-client.ts";
import { entryUrl, numericId } from "./client/validation.ts";
import { decodeLogin } from "./decode/login.ts";
import { contestCatalog } from "./legacy/contest-catalog.ts";
import { initialProfile, type InstanceProfile, type Observe } from "./profile/instance-profile.ts";
import { contestInfo, probe } from "./profile/probe.ts";
import { type EjudgeSession, openSession } from "./session/ejudge-session.ts";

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
};
export function createEjudgeProvider({
  transport,
  logger,
}: {
  readonly transport: Transport;
  readonly logger?: Logger;
}): EjudgeProvider {
  const profiles = new Map<string, InstanceProfile>();
  const available: AvailabilityCache = new Map();
  const profile = (instance: InstanceRef) =>
    profiles.get(entryUrl(instance).href) ?? initialProfile(instance);
  const connection = (instance: InstanceRef) => {
    const key = entryUrl(instance).href;
    const observe: Observe = (field, value) =>
      profiles.set(key, { ...profile(instance), [field]: value });
    return { transport, instance, observe };
  };
  return {
    kind: "ejudge",
    transport,
    profile,
    catalog: async (instance, signal) => {
      const ctx = connection(instance);
      if (profile(instance).contestList === "unknown") {
        ctx.observe("contestList", await probe(client(ctx), instance, signal));
      }
      return profile(instance).contestList === "yes"
        ? contestCatalog(client(ctx), instance)
        : undefined;
    },
    probe: async (instance, signal) => {
      const ctx = connection(instance);
      ctx.observe("contestList", await probe(client(ctx), instance, signal));
      return profile(instance);
    },
    contestInfo: async (ref, signal) =>
      await contestInfo(client(connection(ref.instance)), ref, signal),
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
      logger?.debug("eJudge participant session opened");
      return session;
    },
  };
}
