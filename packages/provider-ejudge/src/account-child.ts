import {
  type AccountSession,
  type ContestRef,
  type ContestSession,
  type ContestSummary,
  type InstanceRef,
  isProviderError,
  providerError,
  type RetryCatalogStatus,
  type UserIdentity,
} from "@better-judge/contract";

import { client, type SessionPair } from "./client/ejudge-client.ts";
import { checkAborted } from "./client/retry-policy.ts";
import { malformed, numericId } from "./client/validation.ts";
import { decodeLogin, decodePair } from "./decode/login.ts";

export type EjudgeAccountSnapshot = {
  readonly instance: InstanceRef;
  readonly user: UserIdentity;
  readonly pair: SessionPair;
};

type ResolveUser = (
  fallback: UserIdentity,
  readName: () => Promise<UserIdentity>,
) => Promise<UserIdentity>;

type ChildRequest = {
  readonly result: unknown;
  readonly contestId: string;
  readonly contestTitle?: string;
  readonly signal?: AbortSignal;
  readonly resolveUser: ResolveUser;
  readonly retryCatalogStatus?: RetryCatalogStatus;
};

export type ChildOptions = {
  readonly connection: (instance: InstanceRef) => Parameters<typeof client>[0];
  readonly openContest: (
    snapshot: { readonly ref: ContestRef; readonly user: UserIdentity; readonly pair: SessionPair },
    request: ChildRequest,
  ) => Promise<ContestSession>;
};

const isSamePair = (left: SessionPair, right: SessionPair): boolean =>
  left.SID === right.SID && left.EJSID === right.EJSID;

const identifyChild = async (
  options: ChildOptions,
  snapshot: EjudgeAccountSnapshot,
  request: ChildRequest,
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
      user: user.displayName === user.login ? childUser : user,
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
  options: ChildOptions,
  snapshot: EjudgeAccountSnapshot,
  request: Parameters<typeof identifyChild>[2],
): Promise<ContestSession> => {
  const child = await identifyChild(options, snapshot, request);
  try {
    return await options.openContest(child, request);
  } catch (error) {
    if (isProviderError(error) && error.kind === "sessionExpired") {
      throw providerError({ kind: "forbidden", retryable: false }, error, {
        reason: error.message,
      });
    }
    throw error;
  }
};

const closeChild = async (session: ContestSession) => {
  await Promise.allSettled([session.logout(AbortSignal.timeout(6000))]);
};

const isUnavailableContest = (error: unknown) =>
  isProviderError(error) &&
  ["forbidden", "notFound", "contestNotRunning"].includes(error.kind) &&
  error.cause !== "password change required";

const accountName = (initial: UserIdentity, isClosed: () => boolean) => {
  let user = initial;
  let lookup: Promise<UserIdentity> | undefined;
  const resolve: ResolveUser = async (fallback, readName) => {
    if (lookup === undefined) {
      lookup = readName();
      const named = await lookup;
      if (!isClosed()) {
        user = named;
      }
    } else {
      // A rejected child must not reject another child's opening.
      const [named] = await Promise.allSettled([lookup]);
      if (!isClosed() && user.displayName === user.login && named.status === "rejected") {
        user = fallback;
      }
    }
    // The host stages a separate session snapshot under each accepted user object.
    return { ...user };
  };
  return { current: () => user, resolve };
};

function childOpening(
  options: ChildOptions,
  { snapshot, api }: { snapshot: EjudgeAccountSnapshot; api: ReturnType<typeof client> },
  { checkOpen, resolveUser }: { checkOpen: () => void; resolveUser: ResolveUser },
) {
  return async (
    contestId: string,
    {
      signal,
      ...catalog
    }: Pick<ChildRequest, "contestTitle" | "retryCatalogStatus" | "signal"> = {},
  ) => {
    const result = await api.json(
      { action: "enter-contest-json", params: { contest_id: numericId(contestId) } },
      (reply) => reply.result,
      signal,
    );
    const session = await openChild(options, snapshot, {
      result,
      contestId,
      resolveUser,
      ...catalog,
      ...(signal !== undefined && { signal }),
    });
    try {
      checkAborted(signal);
      checkOpen();
      return session;
    } catch (error) {
      await closeChild(session);
      throw error;
    }
  };
}

async function prepareChild(
  open: ReturnType<typeof childOpening>,
  contests: readonly ContestSummary[],
  signal?: AbortSignal,
): Promise<ContestSession | undefined> {
  for (const { ref, title } of contests) {
    try {
      return await open(ref.contestId, {
        contestTitle: title,
        ...(signal !== undefined && { signal }),
      });
    } catch (error) {
      if (!isUnavailableContest(error)) {
        throw error;
      }
    }
  }
  checkAborted(signal);
  return undefined;
}

type AccountChildren = {
  readonly isClosed: boolean;
  readonly user: UserIdentity;
  readonly checkOpen: () => void;
  readonly prepare: (contests: readonly ContestSummary[], signal?: AbortSignal) => Promise<void>;
  readonly enter: AccountSession["enter"];
  readonly close: () => Promise<void>;
};

export function accountChildren(
  options: ChildOptions,
  snapshot: EjudgeAccountSnapshot,
  api: ReturnType<typeof client>,
): AccountChildren {
  let prepared: ContestSession | undefined;
  let isClosed = false;
  const checkOpen = () => {
    if (isClosed) {
      throw providerError({ kind: "sessionExpired", retryable: false }, "account closed");
    }
  };
  const name = accountName(snapshot.user, () => isClosed);
  const open = childOpening(options, { snapshot, api }, { checkOpen, resolveUser: name.resolve });
  return {
    get isClosed() {
      return isClosed;
    },
    get user() {
      return name.current();
    },
    checkOpen,
    prepare: async (contests: readonly ContestSummary[], signal?: AbortSignal) => {
      prepared = await prepareChild(open, contests, signal);
      if (prepared !== undefined && signal?.aborted === true) {
        await closeChild(prepared);
        prepared = undefined;
      }
      checkAborted(signal);
    },
    enter: async (contestId, signal, retryCatalogStatus) => {
      checkOpen();
      checkAborted(signal);
      if (prepared?.ref.contestId === contestId) {
        const session = prepared;
        prepared = undefined;
        return session;
      }
      return await open(contestId, {
        ...(signal !== undefined && { signal }),
        ...(retryCatalogStatus !== undefined && { retryCatalogStatus }),
      });
    },
    close: async () => {
      isClosed = true;
      const child = prepared;
      prepared = undefined;
      if (child !== undefined) {
        await closeChild(child);
      }
    },
  };
}
