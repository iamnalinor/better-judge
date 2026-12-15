import type { ContestRef, InstanceRef, UserIdentity } from "@better-judge/contract";
import type { EjudgeAccountSnapshot, EjudgeSessionSnapshot } from "@better-judge/provider-ejudge";

const prefix = (instance: InstanceRef): string =>
  `bj:mock:session:${encodeURIComponent(instance.origin)}:${encodeURIComponent(instance.entryPath)}:`;

const contestPrefix = (ref: ContestRef): string => `${prefix(ref.instance)}${ref.contestId}:`;

const keyFor = ({ ref, user }: EjudgeSessionSnapshot): string => `${contestPrefix(ref)}${user.id}`;

const readKeys = (storage: Storage, startsWith: string): string[] => {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key?.startsWith(startsWith) === true) {
      keys.push(key);
    }
  }
  return keys;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isSessionToken = (value: unknown): value is string =>
  typeof value === "string" && /^[\da-f]{16}$/u.test(value);

const isPositiveId = (value: unknown): value is string =>
  typeof value === "string" && /^[1-9]\d*$/u.test(value);

const decodeUser = (value: unknown): null | UserIdentity => {
  if (!isRecord(value)) {
    return null;
  }
  const { id, login, displayName } = value;
  return typeof login === "string" && typeof displayName === "string" && isPositiveId(id)
    ? { id, login, displayName }
    : null;
};

const decodeSnapshot = (raw: string, instance: InstanceRef): EjudgeSessionSnapshot | null => {
  const value: unknown = JSON.parse(raw);
  if (!isRecord(value) || !isRecord(value["pair"])) {
    return null;
  }
  const { contestId, pair } = value;
  const user = decodeUser(value["user"]);
  const { SID, EJSID } = pair;
  return user !== null && isPositiveId(contestId) && isSessionToken(SID) && isSessionToken(EJSID)
    ? { ref: { instance, contestId }, user, pair: { SID, EJSID } }
    : null;
};

const storageAccess =
  (area: "localStorage" | "sessionStorage") =>
  <T>(fallback: T, perform: (storage: Storage) => T): T => {
    try {
      return perform(globalThis[area]);
    } catch {
      // A blocked or full browser store must not prevent a normal sign-in.
      return fallback;
    }
  };

export const createSavedSessions = (
  instance: InstanceRef,
  area: "localStorage" | "sessionStorage" = "localStorage",
) => {
  const withStorage = storageAccess(area);
  return {
    remember: (snapshot: EjudgeSessionSnapshot): void => {
      withStorage(undefined, (storage) => {
        const { ref, user, pair } = snapshot;
        const key = keyFor(snapshot);
        storage.setItem(key, JSON.stringify({ contestId: ref.contestId, user, pair }));
        // The demo exposes one active account per contest, as does its in-memory adapter registry.
        const contestKeys = readKeys(storage, contestPrefix(ref));
        for (const other of contestKeys) {
          if (other !== key) {
            storage.removeItem(other);
          }
        }
      });
    },
    load: (): readonly EjudgeSessionSnapshot[] =>
      withStorage<readonly EjudgeSessionSnapshot[]>([], (storage) =>
        readKeys(storage, prefix(instance)).flatMap((key) => {
          try {
            const raw = storage.getItem(key);
            const snapshot = raw === null ? null : decodeSnapshot(raw, instance);
            return snapshot !== null && key === keyFor(snapshot) ? [snapshot] : [];
          } catch {
            return [];
          }
        }),
      ),
    forgetExpired: (snapshot: EjudgeSessionSnapshot): void => {
      withStorage(undefined, (storage) => {
        const key = keyFor(snapshot);
        const raw = storage.getItem(key);
        const saved = raw === null ? null : decodeSnapshot(raw, instance);
        if (saved?.pair.SID === snapshot.pair.SID && saved.pair.EJSID === snapshot.pair.EJSID) {
          storage.removeItem(key);
        }
      });
    },
    clear: (ref?: ContestRef): void => {
      withStorage(undefined, (storage) => {
        const startsWith = ref === undefined ? prefix(instance) : contestPrefix(ref);
        for (const key of readKeys(storage, startsWith)) {
          storage.removeItem(key);
        }
      });
    },
  };
};

export const createSavedAccount = (instance: InstanceRef) => {
  const withStorage = storageAccess("sessionStorage");
  const key = `bj:mock:account:${JSON.stringify([instance.origin, instance.entryPath])}`;
  const parse = (storage: Storage): EjudgeAccountSnapshot | undefined => {
    const raw = storage.getItem(key);
    if (raw === null) {
      return undefined;
    }
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) || !isRecord(value["pair"])) {
      return undefined;
    }
    const user = decodeUser(value["user"]);
    const { SID, EJSID } = value["pair"];
    return user === null || !isSessionToken(SID) || !isSessionToken(EJSID)
      ? undefined
      : { instance, user, pair: { SID, EJSID } };
  };
  return {
    load: () => withStorage(undefined, parse),
    remember: ({ user, pair }: EjudgeAccountSnapshot) => {
      withStorage(undefined, (storage) => {
        storage.setItem(key, JSON.stringify({ user, pair }));
      });
    },
    forget: ({ pair }: EjudgeAccountSnapshot) => {
      withStorage(undefined, (storage) => {
        const saved = parse(storage);
        if (saved?.pair.SID === pair.SID && saved.pair.EJSID === pair.EJSID) {
          storage.removeItem(key);
        }
      });
    },
  };
};
