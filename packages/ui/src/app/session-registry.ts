import {
  type Capabilities,
  capabilitiesOf,
  type ContestRef,
  type ContestSession,
} from "@better-judge/contract";

export type SessionRegistry = {
  readonly get: (ref: ContestRef, userId?: string) => ContestSession | undefined;
  readonly set: (session: ContestSession) => void;
  readonly remove: (ref: ContestRef) => ContestSession | undefined;
  readonly removeAll: () => readonly ContestSession[];
  readonly first: () => ContestSession | undefined;
  readonly capabilities: (ref: ContestRef) => Capabilities | undefined;
  readonly version: (ref: ContestRef) => number;
  readonly logoutEpoch: (ref: ContestRef) => number;
  readonly subscribe: (listener: () => void) => () => void;
  readonly clear: () => void;
};

export const isSameContestRef = (left: ContestRef, right: ContestRef): boolean =>
  left.instance.origin === right.instance.origin &&
  left.instance.entryPath === right.instance.entryPath &&
  left.contestId === right.contestId;

const contestScope = (ref: ContestRef): readonly [string, string, string] => [
  ref.instance.origin,
  ref.instance.entryPath,
  ref.contestId,
];

const contestScopeKey = (ref: ContestRef): string => JSON.stringify(contestScope(ref));

const sessionKey = (ref: ContestRef, userId: string): string =>
  JSON.stringify([...contestScope(ref), userId]);

const isActive = (session: ContestSession, activeUsers: ReadonlyMap<string, string>): boolean =>
  activeUsers.get(contestScopeKey(session.ref)) === session.user.id;

/** Keeps sessions scoped to the endpoint, contest and user. */
export const createSessionRegistry = (): SessionRegistry => {
  const sessions = new Map<string, ContestSession>();
  const activeUsers = new Map<string, string>();
  const versions = new Map<string, number>();
  const logoutEpochs = new Map<string, number>();
  const capabilitiesCache = new WeakMap<ContestSession, Capabilities>();
  const listeners = new Set<() => void>();

  const bumpLogoutEpoch = (ref: ContestRef): void => {
    const scope = contestScopeKey(ref);
    logoutEpochs.set(scope, (logoutEpochs.get(scope) ?? 0) + 1);
  };

  const notify = (ref: ContestRef): void => {
    const scope = contestScopeKey(ref);
    versions.set(scope, (versions.get(scope) ?? 0) + 1);
    for (const listener of listeners) {
      listener();
    }
  };

  const get = (ref: ContestRef, userId?: string): ContestSession | undefined => {
    const resolvedUserId = userId ?? activeUsers.get(contestScopeKey(ref));
    return resolvedUserId === undefined ? undefined : sessions.get(sessionKey(ref, resolvedUserId));
  };

  const removeAll = (): readonly ContestSession[] => {
    const removed = [...sessions.values()];
    sessions.clear();
    activeUsers.clear();
    for (const session of removed) {
      bumpLogoutEpoch(session.ref);
      notify(session.ref);
    }
    return removed;
  };

  return {
    get,
    set: (session) => {
      sessions.set(sessionKey(session.ref, session.user.id), session);
      activeUsers.set(contestScopeKey(session.ref), session.user.id);
      notify(session.ref);
    },
    remove: (ref) => {
      const scope = contestScopeKey(ref);
      const userId = activeUsers.get(scope);
      const existing = get(ref, userId);
      bumpLogoutEpoch(ref);
      if (userId !== undefined) {
        sessions.delete(sessionKey(ref, userId));
        activeUsers.delete(scope);
        notify(ref);
      }
      return existing;
    },
    removeAll,
    first: () => [...sessions.values()].find((session) => isActive(session, activeUsers)),
    capabilities: (ref) => {
      const session = get(ref);
      if (session === undefined) {
        return;
      }
      const cached = capabilitiesCache.get(session);
      if (cached !== undefined) {
        return cached;
      }
      const derived = capabilitiesOf(session);
      capabilitiesCache.set(session, derived);
      return derived;
    },
    version: (ref) => versions.get(contestScopeKey(ref)) ?? 0,
    logoutEpoch: (ref) => logoutEpochs.get(contestScopeKey(ref)) ?? 0,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    clear: () => {
      removeAll();
      listeners.clear();
    },
  };
};
