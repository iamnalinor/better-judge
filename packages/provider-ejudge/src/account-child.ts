import {
  type ContestRef,
  type ContestSession,
  type ContestSummary,
  type InstanceRef,
  isProviderError,
  providerError,
  type UserIdentity,
} from "@better-judge/contract";

import { client, type SessionPair } from "./client/ejudge-client.ts";
import { malformed, numericId } from "./client/validation.ts";
import { decodeLogin, decodePair, hasDisplayName } from "./decode/login.ts";
import { participantName } from "./legacy/participant-name.ts";

export type EjudgeAccountSnapshot = {
  readonly instance: InstanceRef;
  readonly user: UserIdentity;
  readonly pair: SessionPair;
};

export type ChildOptions = {
  readonly connection: (instance: InstanceRef) => Parameters<typeof client>[0];
  readonly openContest: (
    snapshot: { readonly ref: ContestRef; readonly user: UserIdentity; readonly pair: SessionPair },
    signal?: AbortSignal,
  ) => Promise<ContestSession>;
};

const isSamePair = (left: SessionPair, right: SessionPair): boolean =>
  left.SID === right.SID && left.EJSID === right.EJSID;

const identifyChild = async (
  options: ChildOptions,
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

export const openChild = async (
  options: ChildOptions,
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

async function enterForName(
  api: ReturnType<typeof client>,
  contestId: string,
  signal?: AbortSignal,
): Promise<undefined | { result: unknown }> {
  try {
    return await api.json(
      { action: "enter-contest-json", params: { contest_id: numericId(contestId) } },
      ({ result }) => ({ result }),
      signal,
    );
  } catch (error) {
    // Registration can list contests that reject entry or have yet to open.
    if (
      isProviderError(error) &&
      ["forbidden", "notFound", "contestNotRunning"].includes(error.kind) &&
      error.cause !== "password change required"
    ) {
      return;
    }
    throw error;
  }
}

async function readChildName(
  options: ChildOptions,
  child: Awaited<ReturnType<typeof identifyChild>>,
  { title, signal }: { title: string; signal?: AbortSignal },
): Promise<UserIdentity> {
  const { pair, ref, user } = child;
  const api = client(options.connection(ref.instance), () => pair);
  try {
    return await participantName(api, { pair, user, contestTitle: title }, signal);
  } catch (error) {
    // The short-lived contest session can expire independently of the account.
    if (isProviderError(error) && error.kind === "sessionExpired") {
      return user;
    }
    throw error;
  } finally {
    await Promise.allSettled([
      api.json({ action: "logout" }, () => undefined, AbortSignal.timeout(6000)),
    ]);
  }
}

// Discover once before exposing the account and starting parallel catalog previews.
export async function catalogUser(
  options: ChildOptions,
  {
    api,
    snapshot,
    contests,
  }: {
    api: ReturnType<typeof client>;
    snapshot: EjudgeAccountSnapshot;
    contests: readonly ContestSummary[];
  },
  signal?: AbortSignal,
): Promise<UserIdentity> {
  const { user } = snapshot;
  if (!hasDisplayName(user)) {
    for (const {
      ref: { contestId },
      title,
    } of contests) {
      const entry = await enterForName(api, contestId, signal);
      if (entry !== undefined) {
        const child = await identifyChild(options, snapshot, { ...entry, contestId });
        return await readChildName(options, child, {
          title,
          ...(signal !== undefined && { signal }),
        });
      }
    }
  }
  return user;
}
