/** Names the Web Lock held while one send attempt is live in any tab. */
const lockName = (key: string, attemptId?: string): string =>
  attemptId === undefined ? `${key}:attempt` : `${key}:attempt:${attemptId}`;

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

const claimExtension = async (hasOwner: Owner, attempt: string): Promise<() => void> => {
  if (!(await hasOwner(attempt, "claim"))) {
    throw new Error("Cannot register question sender");
  }
  const finish = async (): Promise<void> => {
    try {
      await hasOwner(attempt, "release");
    } catch {
      // A failed cleanup stays locked until the tab disappears.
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
its Web Lock so another tab can offer manual comparison once the 45-second minimum passes.
*/
export const acquireAttemptLock = async (key: string, attemptId: string): Promise<() => void> => {
  const name = lockName(key, attemptId);
  const owner = extensionOwner();
  if (owner !== undefined) {
    return await claimExtension(owner, attemptId);
  }
  activeLocal.add(name);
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
    const locks = webLocks();
    return locks === undefined
      ? "unknown"
      : await locks.request(name, { ifAvailable: true }, (lock) =>
          lock === null ? "held" : "free",
        );
  } catch {
    return "unknown";
  }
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
