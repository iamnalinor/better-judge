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

const contestScopeKey = (ref: ContestRef): string => `${ref.instance.origin}\0${ref.contestId}`;

const sessionKey = (ref: ContestRef, userId: string): string =>
  `${ref.instance.origin}\0${ref.contestId}\0${userId}`;

/** Keeps ContestSession instances isolated inside a closure keyed by (origin, contestId, userId). */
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
    removeAll: () => {
      const removed = [...sessions.values()];
      sessions.clear();
      activeUsers.clear();
      for (const session of removed) {
        bumpLogoutEpoch(session.ref);
        notify(session.ref);
      }
      return removed;
    },
    first: () => sessions.values().next().value,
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
      sessions.clear();
      activeUsers.clear();
      listeners.clear();
    },
  };
};
