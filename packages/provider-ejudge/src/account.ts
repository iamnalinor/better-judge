import { z } from "zod";

import {
  type AccountAccess,
  type AccountSession,
  type ContestSummary,
  type InstanceRef,
  isProviderError,
  providerError,
} from "@better-judge/contract";

import {
  catalogUser,
  type ChildOptions,
  type EjudgeAccountSnapshot,
  openChild,
} from "./account-child.ts";
import { client, jsonReply } from "./client/ejudge-client.ts";
import { checkAborted } from "./client/retry-policy.ts";
import { decode, entryUrl, numericId } from "./client/validation.ts";
import { decodeLogin, hasDisplayName } from "./decode/login.ts";

export type { EjudgeAccountSnapshot } from "./account-child.ts";

/** Keep snapshots in the host's session store, outside UI and query caches. */
export type EjudgeAccountSnapshots = {
  readonly load: (instance: InstanceRef) => EjudgeAccountSnapshot | undefined;
  /** Stage by identity. Persist only after the app accepts this same user object. */
  readonly stage: (snapshot: EjudgeAccountSnapshot) => void;
  /** Forget only if the stored pair still matches this snapshot. */
  readonly forget: (snapshot: EjudgeAccountSnapshot) => void;
};

type AccountOptions = ChildOptions & {
  readonly registrationPath?: (instance: InstanceRef) => string | undefined;
  readonly snapshots?: EjudgeAccountSnapshots;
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
  api: ReturnType<typeof client>,
): AccountSession => {
  const { instance } = snapshot;
  let user = snapshot.user;
  let isClosed = false;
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
      if (isClosed || signal?.aborted === true) {
        await Promise.allSettled([session.logout(AbortSignal.timeout(6000))]);
        checkAborted(signal);
        checkOpen();
      }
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

const initializeAccount = async (
  options: AccountOptions,
  { snapshot, registration }: { snapshot: EjudgeAccountSnapshot; registration: InstanceRef },
  signal?: AbortSignal,
): Promise<AccountSession> => {
  const api = client(options.connection(registration), () => snapshot.pair);
  const contests = await loadCatalog(api, snapshot.instance, signal);
  const user = await catalogUser(options, { api, snapshot, contests }, signal);
  checkAborted(signal);
  return withInitialCatalog(makeAccount(options, { ...snapshot, user }, api), contests);
};

const withInitialCatalog = (
  account: AccountSession,
  initial: readonly ContestSummary[],
): AccountSession => {
  let first = initial;
  let hasInitialCatalog = true;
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
    try {
      const validated = await initializeAccount(options, { snapshot, registration }, signal);
      options.snapshots?.stage({ ...snapshot, user: validated.user });
      return validated;
    } catch (error) {
      const unaccepted = client(options.connection(registration), () => pair);
      await Promise.allSettled([
        unaccepted.json({ action: "logout" }, () => undefined, AbortSignal.timeout(6000)),
      ]);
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
        const account = await initializeAccount(
          options,
          { snapshot: { ...snapshot, instance }, registration },
          signal,
        );
        if (account.user !== snapshot.user) {
          options.snapshots?.stage({ ...snapshot, instance, user: account.user });
        }
        return account;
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
