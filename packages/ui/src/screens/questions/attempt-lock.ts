/** Names the Web Lock held while one send attempt is live in any tab. */
const lockName = (key: string, attemptId?: string): string =>
  attemptId === undefined ? `${key}:attempt` : `${key}:attempt:${attemptId}`;

const leaseKey = (key: string, attemptId: string): string => `${key}:lease:${attemptId}`;

/** Renewable lease used when Web Locks are missing or denied (e.g. insecure origins or iframes). */
const LEASE_MS = 10_000;
const LEASE_RENEW_MS = 3000;
const DOCUMENT_ID = crypto.getRandomValues(new Uint32Array(2)).join("-");

/** Tracks attempts live in this document even when Web Locks are unavailable. */
const activeLocal = new Set<string>();

const webLocks = (): LockManager | undefined =>
  typeof navigator === "undefined" ? undefined : (navigator as Partial<Navigator>).locks;

type Owner = (attempt: string, operation: "check" | "claim" | "release") => Promise<boolean>;

const extensionOwner = (): Owner | undefined => {
  try {
    const store: Storage & { readonly questionOwner?: Owner } = localStorage;
    return store.questionOwner;
  } catch {
    return undefined;
  }
};

type LeaseRecord = {
  readonly owner: string;
  readonly expiresAt: number;
};

const parseLease = (raw: null | string): LeaseRecord | undefined => {
  if (raw === null) {
    return undefined;
  }
  try {
    const value: unknown = JSON.parse(raw);
    return typeof value === "object" &&
      value !== null &&
      "owner" in value &&
      typeof value.owner === "string" &&
      "expiresAt" in value &&
      typeof value.expiresAt === "number" &&
      Number.isFinite(value.expiresAt)
      ? { owner: value.owner, expiresAt: value.expiresAt }
      : undefined;
  } catch {
    return undefined;
  }
};

const writeLease = (key: string): void => {
  try {
    const record: LeaseRecord = { owner: DOCUMENT_ID, expiresAt: Date.now() + LEASE_MS };
    localStorage.setItem(key, JSON.stringify(record));
  } catch {
    // Storage may be full; Web Lock or local tracking still guards this document.
  }
};

const clearOwnLease = (key: string): void => {
  try {
    const lease = parseLease(localStorage.getItem(key));
    if (lease?.owner === DOCUMENT_ID) {
      localStorage.removeItem(key);
    }
  } catch {
    // Best effort cleanup; expired leases are ignored automatically.
  }
};

const startLease = (key: string): (() => void) => {
  writeLease(key);
  const timer = setInterval(() => {
    writeLease(key);
  }, LEASE_RENEW_MS);
  let isStopped = false;
  const stop = (): void => {
    if (isStopped) {
      return;
    }
    isStopped = true;
    clearInterval(timer);
    globalThis.removeEventListener("pagehide", stop);
    clearOwnLease(key);
  };
  globalThis.addEventListener("pagehide", stop, { once: true });
  return stop;
};

const leaseState = (key: string, attemptId: string): "free" | "held" | "unknown" => {
  const storageKey = leaseKey(key, attemptId);
  let raw: null | string;
  try {
    raw = localStorage.getItem(storageKey);
  } catch {
    return "unknown";
  }
  const lease = parseLease(raw);
  if (lease === undefined) {
    return "free";
  }
  if (lease.expiresAt > Date.now()) {
    return "held";
  }
  try {
    localStorage.removeItem(storageKey);
  } catch {
    // Expired lease is treated as free even if cleanup fails.
  }
  return "free";
};

const claimExtension = async (hasOwner: Owner, attempt: string): Promise<() => void> => {
  if (!(await hasOwner(attempt, "claim"))) {
    throw new Error("Cannot register question sender");
  }
  const finish = async (): Promise<void> => {
    try {
      await hasOwner(attempt, "release");
    } catch {
      // A failed cleanup stays locked until the document stops answering liveness checks.
    }
  };
  const release = (): void => {
    globalThis.removeEventListener("pagehide", release);
    void finish();
  };
  globalThis.addEventListener("pagehide", release, { once: true });
  return release;
};

/**
Holds a lock for the lifetime of a send attempt. When a tab closes or crashes, the browser releases
its Web Lock (or its fallback lease expires) so another tab can offer manual comparison once the
45-second minimum passes.
*/
export const acquireAttemptLock = async (key: string, attemptId: string): Promise<() => void> => {
  const name = lockName(key, attemptId);
  const owner = extensionOwner();
  if (owner !== undefined) {
    return await claimExtension(owner, attemptId);
  }
  activeLocal.add(name);
  const stopLease = startLease(leaseKey(key, attemptId));
  const done = Promise.withResolvers<undefined>();
  const acquired = Promise.withResolvers<undefined>();
  const locks = webLocks();
  if (locks !== undefined) {
    const hold = async (): Promise<void> => {
      try {
        await locks.request(name, async () => {
          acquired.resolve(undefined);
          await done.promise;
        });
      } catch {
        acquired.resolve(undefined);
      }
    };
    void hold();
    await acquired.promise;
  }
  let isReleased = false;
  return () => {
    if (isReleased) {
      return;
    }
    isReleased = true;
    stopLease();
    activeLocal.delete(name);
    done.resolve(undefined);
  };
};

/** Legacy records predate attempt IDs. A failed probe for a modern record proves nothing. */
export const attemptState = async (
  key: string,
  attemptId?: string,
): Promise<"free" | "held" | "unknown"> => {
  if (attemptId === undefined) {
    return "free";
  }
  const name = lockName(key, attemptId);
  if (activeLocal.has(name)) {
    return "held";
  }
  try {
    const owner = extensionOwner();
    if (owner !== undefined) {
      return (await owner(attemptId, "check")) ? "held" : "free";
    }
  } catch {
    return "unknown";
  }
  const locks = webLocks();
  if (locks !== undefined) {
    try {
      return await locks.request(name, { ifAvailable: true }, (lock) =>
        lock === null ? "held" : "free",
      );
    } catch {
      // Fall back to the renewable document lease when Web Locks are denied.
    }
  }
  return leaseState(key, attemptId);
};

export const waitForAttemptLock = async (
  key: string,
  attemptId: string | undefined,
  signal: AbortSignal,
): Promise<void> => {
  while (!signal.aborted && (await attemptState(key, attemptId)) !== "free") {
    await new Promise<void>((resolve) => {
      const finish = (): void => {
        clearTimeout(timer);
        signal.removeEventListener("abort", finish);
        resolve();
      };
      const timer = setTimeout(finish, 2000);
      signal.addEventListener("abort", finish, { once: true });
    });
  }
};
