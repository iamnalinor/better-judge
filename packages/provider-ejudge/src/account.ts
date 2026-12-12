import { z } from "zod";

import {
  type AccountAccess,
  type AccountSession,
  type ContestRef,
  type ContestSession,
  type InstanceRef,
  isProviderError,
  providerError,
  type UserIdentity,
} from "@better-judge/contract";

import { client, jsonReply, type SessionPair } from "./client/ejudge-client.ts";
import { checkAborted } from "./client/retry-policy.ts";
import { decode, entryUrl, malformed, numericId } from "./client/validation.ts";
import { decodeLogin, decodePair, hasDisplayName } from "./decode/login.ts";

export type EjudgeAccountSnapshot = {
  readonly instance: InstanceRef;
  readonly user: UserIdentity;
  readonly pair: SessionPair;
};

/** Keep snapshots in the host's session store, outside UI and query caches. */
export type EjudgeAccountSnapshots = {
  readonly load: (instance: InstanceRef) => EjudgeAccountSnapshot | undefined;
  /** Stage by identity. Persist only after the app accepts this same user object. */
  readonly stage: (snapshot: EjudgeAccountSnapshot) => void;
  /** Forget only if the stored pair still matches this snapshot. */
  readonly forget: (snapshot: EjudgeAccountSnapshot) => void;
};

type AccountOptions = {
  readonly connection: (instance: InstanceRef) => Parameters<typeof client>[0];
  readonly registrationPath?: (instance: InstanceRef) => string | undefined;
  readonly snapshots?: EjudgeAccountSnapshots;
  readonly openContest: (
    snapshot: { readonly ref: ContestRef; readonly user: UserIdentity; readonly pair: SessionPair },
    signal?: AbortSignal,
  ) => Promise<ContestSession>;
};

const entry = z.object({ id: z.int().positive(), name: z.string() });
const entries = z.array(entry).default([]);
const catalog = z.object({ contests: entries });

const unavailable = () =>
  providerError({ kind: "accountUnavailable", retryable: false }, "registration API unavailable", {
    reason: "REGISTRATION_API_UNAVAILABLE",
    userMessage: "На этом сервере недоступен API общего входа eJudge.",
  });

const siblingPath = (instance: InstanceRef): string | undefined => {
  const { pathname } = entryUrl(instance);
  if (!/\/new-client(?:\.cgi)?$/u.test(pathname)) {
    return;
  }
  return pathname.replace(/\/new-client(\.cgi)?$/u, "/new-register$1");
};

const registerEntry = (
  instance: InstanceRef,
  override: AccountOptions["registrationPath"],
): InstanceRef => {
  const entryPath = override === undefined ? siblingPath(instance) : override(instance);
  if (entryPath === undefined) {
    throw unavailable();
  }
  return { origin: instance.origin, entryPath };
};

const registrationCall = async <T>(run: () => Promise<T>): Promise<T> => {
  try {
    return await run();
  } catch (error) {
    if (
      isProviderError(error) &&
      (error.cause === "login form" ||
        /^protocol \(HTTP (?:405|501)\)$/u.test(error.message) ||
        error.message === "notFound (HTTP 404)")
    ) {
      throw unavailable();
    }
    if (isProviderError(error) && error.cause === "invalid reply") {
      throw providerError({ kind: "protocol", retryable: false }, "invalid registration reply", {
        reason: "INVALID_REGISTRATION_REPLY",
        userMessage: "eJudge вернул некорректный ответ API общего входа.",
      });
    }
    throw error;
  }
};

const isSamePair = (left: SessionPair, right: SessionPair): boolean =>
  left.SID === right.SID && left.EJSID === right.EJSID;

const identifyChild = async (
  options: AccountOptions,
  snapshot: EjudgeAccountSnapshot,
  request: { readonly result: unknown; readonly contestId: string; readonly signal?: AbortSignal },
): Promise<{
  readonly ref: ContestRef;
  readonly user: UserIdentity;
  readonly pair: SessionPair;
}> => {
  const { instance, user, pair } = snapshot;
  const { result, contestId } = request;
  const childPair = decodePair(result);
  if (isSamePair(childPair, pair)) {
    throw malformed();
  }
  try {
    const childUser = decodeLogin(result, contestId).user;
    if (childUser.id !== user.id || childUser.login !== user.login) {
      throw malformed();
    }
    return {
      ref: { instance, contestId },
      user: hasDisplayName(childUser) ? childUser : user,
      pair: childPair,
    };
  } catch (error) {
    const child = client(options.connection(instance), () => childPair);
    await Promise.allSettled([
      child.json({ action: "logout" }, () => undefined, AbortSignal.timeout(6000)),
    ]);
    throw error;
  }
};

const openChild = async (
  options: AccountOptions,
  snapshot: EjudgeAccountSnapshot,
  request: Parameters<typeof identifyChild>[2],
): Promise<ContestSession> => {
  const child = await identifyChild(options, snapshot, request);
  try {
    return await options.openContest(child, request.signal);
  } catch (error) {
    if (isProviderError(error) && error.kind === "sessionExpired") {
      throw providerError(
        { kind: "forbidden", retryable: false },
        "contest rejected child session",
      );
    }
    throw error;
  }
};

const loadCatalog = async (
  api: ReturnType<typeof client>,
  instance: InstanceRef,
  signal?: AbortSignal,
) => {
  return await registrationCall(
    async () =>
      await api.read(
        { action: "user-contests-json" },
        async (response) => {
          const text = await response.text();
          // eJudge omits the outer closing brace when zero contests pass the filters.
          if (
            response.status === 200 &&
            /^\{\s*"ok"\s*:\s*true,\s*"result"\s*:\s*\{\s*\}\s*$/u.test(text)
          ) {
            return [];
          }
          const { result } = jsonReply(text, response.status, "user-contests-json");
          const contests = decode(catalog, result).contests.map(({ id, name }) => ({
            ref: { instance, contestId: String(id) },
            title: name,
          }));
          return [...new Map(contests.map((item) => [item.ref.contestId, item])).values()];
        },
        signal,
      ),
  );
};

const makeAccount = (
  options: AccountOptions,
  snapshot: EjudgeAccountSnapshot,
  registration: InstanceRef,
): AccountSession => {
  const { instance, pair } = snapshot;
  let user = snapshot.user;
  let isClosed = false;
  const api = client(options.connection(registration), () => pair);
  const checkOpen = () => {
    if (isClosed) {
      throw providerError({ kind: "sessionExpired", retryable: false }, "account closed");
    }
  };

  const load: AccountSession["catalog"]["load"] = async (signal) => {
    checkOpen();
    return await loadCatalog(api, instance, signal);
  };
  return {
    get user() {
      return user;
    },
    catalog: { load },
    enter: async (contestId, signal) => {
      checkOpen();
      const result = await api.json(
        { action: "enter-contest-json", params: { contest_id: numericId(contestId) } },
        (reply) => reply.result,
        signal,
      );
      const session = await openChild(
        options,
        { ...snapshot, user },
        {
          result,
          contestId,
          ...(signal !== undefined && { signal }),
        },
      );
      const contestant = session.user;
      user = hasDisplayName(user) ? user : contestant;
      if (!hasDisplayName(contestant)) {
        // A later contest may fill the account name. IDs and login were checked before opening.
        Object.defineProperty(session, "user", { get: () => user, enumerable: true });
      }
      return session;
    },
    logout: async (signal) => {
      if (isClosed) {
        return;
      }
      isClosed = true;
      options.snapshots?.forget(snapshot);
      await api.json({ action: "logout" }, () => undefined, signal);
    },
  };
};

const validateAccount = async (
  account: AccountSession,
  signal?: AbortSignal,
): Promise<AccountSession> => {
  let first = await account.catalog.load(signal);
  let hasInitialCatalog = true;
  checkAborted(signal);
  return {
    ...account,
    get user() {
      return account.user;
    },
    catalog: {
      load: async (nextSignal) => {
        // A cancelled first observer (React Strict Mode) must not consume the validated catalog.
        await Promise.resolve();
        checkAborted(nextSignal);
        if (!hasInitialCatalog) {
          return await account.catalog.load(nextSignal);
        }
        hasInitialCatalog = false;
        const initial = first;
        first = [];
        return initial;
      },
    },
    logout: async (nextSignal) => {
      first = [];
      hasInitialCatalog = false;
      await account.logout(nextSignal);
    },
  };
};

export const accountAccess = (options: AccountOptions): AccountAccess => ({
  login: async (instance, credentials, signal) => {
    const registration = registerEntry(instance, options.registrationPath);
    const api = client(options.connection(registration));
    const { user, pair } = await registrationCall(
      async () =>
        await api.json(
          {
            action: "login-json",
            params: { login: credentials.login, password: credentials.password },
          },
          ({ result }) => decodeLogin(result),
          signal,
        ),
    );
    const snapshot = { instance, user, pair };
    const account = makeAccount(options, snapshot, registration);
    try {
      const validated = await validateAccount(account, signal);
      options.snapshots?.stage(snapshot);
      return validated;
    } catch (error) {
      await Promise.allSettled([account.logout(AbortSignal.timeout(6000))]);
      throw error;
    }
  },
  ...(options.snapshots !== undefined && {
    restore: async (instance: InstanceRef, signal?: AbortSignal) => {
      const snapshot = options.snapshots?.load(instance);
      if (snapshot === undefined || entryUrl(instance).href !== entryUrl(snapshot.instance).href) {
        return;
      }
      try {
        const registration = registerEntry(instance, options.registrationPath);
        return await validateAccount(
          makeAccount(options, { ...snapshot, instance }, registration),
          signal,
        );
      } catch (error) {
        if (
          isProviderError(error) &&
          ["sessionExpired", "accountUnavailable"].includes(error.kind)
        ) {
          options.snapshots?.forget(snapshot);
          return;
        }
        throw error;
      }
    },
  }),
});
