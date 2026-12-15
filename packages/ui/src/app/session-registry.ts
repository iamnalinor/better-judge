import { replaceEqualDeep } from "@tanstack/react-query";

import {
  type Capabilities,
  capabilitiesOf,
  type ContestRef,
  type ContestSession,
} from "@better-judge/contract";

import { createListenerHub } from "./listeners.ts";

export type SessionRegistry = {
  readonly get: (ref: ContestRef, userId?: string) => ContestSession | undefined;
  readonly set: (session: ContestSession) => void;
  readonly remove: (ref: ContestRef) => ContestSession | undefined;
  readonly removeAll: () => readonly ContestSession[];
  readonly first: () => ContestSession | undefined;
  readonly refreshCapabilities: (ref: ContestRef) => void;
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

const createCapabilitySnapshots = () => {
  const cached = new WeakMap<ContestSession, Capabilities>();
  const changed = new WeakSet<ContestSession>();

  // useSyncExternalStore needs a stable reference until a getter actually changes.
  const read = (session: ContestSession): Capabilities => {
    const previous = cached.get(session);
    const next = replaceEqualDeep(previous, capabilitiesOf(session));
    cached.set(session, next);
    // A caller can read the new snapshot before the session operation finishes.
    if (previous !== undefined && next !== previous) {
      changed.add(session);
    }
    return next;
  };
  const didChange = (session: ContestSession): boolean => {
    if (!cached.has(session)) {
      return false;
    }
    read(session);
    return changed.delete(session);
  };
  return { didChange, read };
};

const clearSessions = ({
  activeUsers,
  bumpLogoutEpoch,
  sessions,
  versions,
}: {
  readonly activeUsers: Map<string, string>;
  readonly bumpLogoutEpoch: (ref: ContestRef) => void;
  readonly sessions: Map<string, ContestSession>;
  readonly versions: Map<string, number>;
}): readonly ContestSession[] => {
  const removed = [...sessions.values()];
  if (removed.length === 0) {
    return removed;
  }
  sessions.clear();
  activeUsers.clear();
  for (const session of removed) {
    const scope = contestScopeKey(session.ref);
    bumpLogoutEpoch(session.ref);
    versions.set(scope, (versions.get(scope) ?? 0) + 1);
  }
  return removed;
};

/** Keeps sessions scoped to the endpoint, contest and user. */
export const createSessionRegistry = (): SessionRegistry => {
  const sessions = new Map<string, ContestSession>();
  const activeUsers = new Map<string, string>();
  const versions = new Map<string, number>();
  const logoutEpochs = new Map<string, number>();
  const capabilities = createCapabilitySnapshots();
  const hub = createListenerHub();

  const bumpLogoutEpoch = (ref: ContestRef): void => {
    const scope = contestScopeKey(ref);
    logoutEpochs.set(scope, (logoutEpochs.get(scope) ?? 0) + 1);
  };

  const notify = (ref: ContestRef): void => {
    const scope = contestScopeKey(ref);
    versions.set(scope, (versions.get(scope) ?? 0) + 1);
    hub.emit();
  };

  const get = (ref: ContestRef, userId?: string): ContestSession | undefined => {
    const resolvedUserId = userId ?? activeUsers.get(contestScopeKey(ref));
    return resolvedUserId === undefined ? undefined : sessions.get(sessionKey(ref, resolvedUserId));
  };

  const removeAll = (): readonly ContestSession[] => {
    const removed = clearSessions({ activeUsers, bumpLogoutEpoch, sessions, versions });
    if (removed.length > 0) {
      hub.emit();
    }
    return removed;
  };

  return {
    get,
    set: (session) => {
      const scope = contestScopeKey(session.ref);
      const previousUserId = activeUsers.get(scope);
      if (previousUserId !== undefined && previousUserId !== session.user.id) {
        sessions.delete(sessionKey(session.ref, previousUserId));
      }
      sessions.set(sessionKey(session.ref, session.user.id), session);
      activeUsers.set(scope, session.user.id);
      capabilities.didChange(session);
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
      return session === undefined ? undefined : capabilities.read(session);
    },
    refreshCapabilities: (ref) => {
      const session = get(ref);
      if (session !== undefined && capabilities.didChange(session)) {
        hub.emit();
      }
    },
    version: (ref) => versions.get(contestScopeKey(ref)) ?? 0,
    logoutEpoch: (ref) => logoutEpochs.get(contestScopeKey(ref)) ?? 0,
    subscribe: hub.subscribe,
    clear: () => {
      removeAll();
      hub.clear();
    },
  };
};
