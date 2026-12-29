import { z } from "zod";

import {
  type AccountAccess,
  type AccountSession,
  type ContestSummary,
  type InstanceRef,
  isProviderError,
  providerError,
} from "@better-judge/contract";

import { accountChildren, type ChildOptions, type EjudgeAccountSnapshot } from "./account-child.ts";
import { client, jsonReply } from "./client/ejudge-client.ts";
import { checkAborted } from "./client/retry-policy.ts";
import { decode, entryUrl } from "./client/validation.ts";
import { decodeLogin, useLoginAsDisplayName } from "./decode/login.ts";

export type { EjudgeAccountSnapshot } from "./account-child.ts";

/** Keep snapshots in the host's session store, outside UI and query caches. */
export type EjudgeAccountSnapshots = {
  readonly load: (instance: InstanceRef) => EjudgeAccountSnapshot | undefined;
  /** Captures the external storage version when starting a login or restore attempt. */
  readonly captureVersion?: () => number;
  /** A shared store can recheck the version after the network round trip. */
  readonly isCurrent?: (snapshot: EjudgeAccountSnapshot) => Promise<boolean>;
  /** Checks whether a login attempt started at `version` was superseded by an external session change. */
  readonly isVersionCurrent?: (version: number) => Promise<boolean>;
  /** Stage by identity. Persist only after the app accepts this same user object. */
  readonly stage: (snapshot: EjudgeAccountSnapshot, version?: number) => void;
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
        error.httpStatus === 405 ||
        error.httpStatus === 501 ||
        error.httpStatus === 404)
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

const initializeAccount = async (
  options: AccountOptions,
  { snapshot, registration }: { snapshot: EjudgeAccountSnapshot; registration: InstanceRef },
  signal?: AbortSignal,
): Promise<AccountSession> => {
  const api = client(options.connection(registration), () => snapshot.pair);
  const contests = await loadCatalog(api, snapshot.instance, signal);
  const children = accountChildren(options, snapshot, api);
  await children.prepare(contests, signal);
  return withInitialCatalog(
    {
      get user() {
        return children.user;
      },
      catalog: {
        load: async (nextSignal) => {
          children.checkOpen();
          return await loadCatalog(api, snapshot.instance, nextSignal);
        },
      },
      enter: children.enter,
      logout: async (nextSignal) => {
        if (children.isClosed) {
          return;
        }
        options.snapshots?.forget(snapshot);
        await Promise.all([
          children.close(),
          api.json({ action: "logout" }, () => undefined, nextSignal),
        ]);
      },
    },
    contests,
  );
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

async function releaseUnaccepted(
  options: AccountOptions,
  registration: InstanceRef,
  snapshot: EjudgeAccountSnapshot,
) {
  const api = client(options.connection(registration), () => snapshot.pair);
  await Promise.allSettled([
    api.json({ action: "logout" }, () => undefined, AbortSignal.timeout(6000)),
  ]);
}

const confirmRestored = async (
  snapshots: EjudgeAccountSnapshots | undefined,
  { account, snapshot }: { account: AccountSession; snapshot: EjudgeAccountSnapshot },
  signal?: AbortSignal,
) => {
  checkAborted(signal);
  if ((await snapshots?.isCurrent?.(snapshot)) === false) {
    return;
  }
  checkAborted(signal);
  if (account.user !== snapshot.user) {
    snapshots?.stage({ ...snapshot, user: account.user });
  }
  return account;
};

const stageLoggedIn = async (
  snapshots: EjudgeAccountSnapshots | undefined,
  snapshot: EjudgeAccountSnapshot,
  startVersion: number | undefined,
): Promise<void> => {
  if (startVersion === undefined) {
    snapshots?.stage(snapshot);
    return;
  }
  if ((await snapshots?.isVersionCurrent?.(startVersion)) === false) {
    throw new DOMException("Login superseded by another session", "AbortError");
  }
  snapshots?.stage(snapshot, startVersion);
};

export const accountAccess = (options: AccountOptions): AccountAccess => ({
  login: async (instance, credentials, signal) => {
    const startVersion = options.snapshots?.captureVersion?.();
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
      await stageLoggedIn(options.snapshots, { ...snapshot, user: validated.user }, startVersion);
      return validated;
    } catch (error) {
      await releaseUnaccepted(options, registration, snapshot);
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
          {
            snapshot: { ...snapshot, instance, user: useLoginAsDisplayName(snapshot.user) },
            registration,
          },
          signal,
        );
        return await confirmRestored(options.snapshots, { account, snapshot }, signal);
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
