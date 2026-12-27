import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type Logger, providerError } from "@better-judge/contract";
import {
  computeBackoffDelay,
  type ConnectionEnvironment,
  createConnectionMonitor,
  createContestApp,
} from "@better-judge/ui";

import {
  createMockProvider,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
} from "./support/mock-provider.ts";

type MockEnv = {
  readonly env: ConnectionEnvironment;
  setHidden: (isHidden: boolean) => void;
  fireOnline: () => void;
  fireOffline: () => void;
  readonly listenerCounts: () => { online: number; offline: number; visibility: number };
};

const createMockEnvironment = (): MockEnv => {
  let isHidden = false;
  const onlineHandlers = new Set<() => void>();
  const offlineHandlers = new Set<() => void>();
  const visibilityHandlers = new Set<() => void>();

  return {
    env: {
      isHidden: () => isHidden,
      onOnline: (handler) => {
        onlineHandlers.add(handler);
        return () => {
          onlineHandlers.delete(handler);
        };
      },
      onOffline: (handler) => {
        offlineHandlers.add(handler);
        return () => {
          offlineHandlers.delete(handler);
        };
      },
      onVisibilityChange: (handler) => {
        visibilityHandlers.add(handler);
        return () => {
          visibilityHandlers.delete(handler);
        };
      },
    },
    setHidden: (next) => {
      isHidden = next;
      for (const handler of visibilityHandlers) {
        handler();
      }
    },
    fireOnline: () => {
      for (const handler of onlineHandlers) {
        handler();
      }
    },
    fireOffline: () => {
      for (const handler of offlineHandlers) {
        handler();
      }
    },
    listenerCounts: () => ({
      online: onlineHandlers.size,
      offline: offlineHandlers.size,
      visibility: visibilityHandlers.size,
    }),
  };
};

describe("computeBackoffDelay", () => {
  it("grows exponentially and caps at maxDelayMs with bounded jitter", () => {
    const config = {
      initialDelayMs: 1000,
      maxDelayMs: 30_000,
      jitterRatio: 0.2,
      random: () => 1,
    };
    expect(computeBackoffDelay(0, config)).toBe(1000);
    expect(computeBackoffDelay(1, config)).toBe(2000);
    expect(computeBackoffDelay(2, config)).toBe(4000);
    expect(computeBackoffDelay(5, config)).toBe(30_000);
    expect(computeBackoffDelay(12, config)).toBe(30_000);

    const minJitter = computeBackoffDelay(5, { ...config, random: () => 0 });
    expect(minJitter).toBe(24_000);
    expect(computeBackoffDelay(5, { ...config, maxDelayMs: -1 })).toBe(0);
  });
});

describe("createConnectionMonitor", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("retries with capped exponential backoff and recovers to online on probe success", async () => {
    const mockEnv = createMockEnvironment();
    let shouldSucceed = false;
    const probe = vi.fn(
      (): Promise<void> =>
        shouldSucceed
          ? Promise.resolve()
          : Promise.reject(providerError({ kind: "offline", retryable: true }, null)),
    );

    const monitor = createConnectionMonitor({
      probe,
      initialDelayMs: 1000,
      maxDelayMs: 4000,
      jitterRatio: 0,
      environment: mockEnv.env,
    });

    expect(monitor.getSnapshot()).toBe("online");
    monitor.reportNetworkError(providerError({ kind: "timeout", retryable: true }, null));
    expect(monitor.getSnapshot()).toBe("reconnecting");

    await vi.advanceTimersByTimeAsync(1000);
    expect(probe).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1999);
    expect(probe).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(probe).toHaveBeenCalledTimes(2);

    // Next delay is capped at 4000 ms (attempt 2 -> 4000, attempt 3 -> still 4000).
    await vi.advanceTimersByTimeAsync(4000);
    expect(probe).toHaveBeenCalledTimes(3);

    shouldSucceed = true;
    await vi.advanceTimersByTimeAsync(4000);
    expect(probe).toHaveBeenCalledTimes(4);
    expect(monitor.getSnapshot()).toBe("online");

    // No further probes once online.
    await vi.advanceTimersByTimeAsync(30_000);
    expect(probe).toHaveBeenCalledTimes(4);

    monitor.dispose();
  });

  it("pauses while document is hidden and resumes when visible again", async () => {
    const mockEnv = createMockEnvironment();
    const probe = vi.fn(
      (): Promise<void> =>
        Promise.reject(providerError({ kind: "offline", retryable: true }, null)),
    );

    const monitor = createConnectionMonitor({
      probe,
      initialDelayMs: 1000,
      jitterRatio: 0,
      environment: mockEnv.env,
    });

    monitor.reportNetworkError(providerError({ kind: "offline", retryable: true }, null));
    mockEnv.setHidden(true);

    await vi.advanceTimersByTimeAsync(20_000);
    expect(probe).toHaveBeenCalledTimes(0);

    mockEnv.setHidden(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(probe).toHaveBeenCalledTimes(1);

    monitor.dispose();
  });

  it("triggers an immediate probe on online event and cleans up all listeners on dispose", async () => {
    const probe = vi.fn((): Promise<void> => Promise.resolve());
    const monitor = createConnectionMonitor({
      probe,
      initialDelayMs: 10_000,
      jitterRatio: 0,
    });

    monitor.reportNetworkError(providerError({ kind: "offline", retryable: true }, null));
    expect(monitor.getSnapshot()).toBe("reconnecting");
    expect(probe).toHaveBeenCalledTimes(0);

    globalThis.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(0);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(monitor.getSnapshot()).toBe("online");

    // Force offline then dispose before firing browser events.
    globalThis.dispatchEvent(new Event("offline"));
    expect(monitor.getSnapshot()).toBe("offline");

    monitor.dispose();

    globalThis.dispatchEvent(new Event("online"));
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it("stays offline on a late request failure until the browser goes online", async () => {
    const mockEnv = createMockEnvironment();
    const probe = vi.fn(() => Promise.resolve());
    const monitor = createConnectionMonitor({ environment: mockEnv.env, probe });
    mockEnv.fireOffline();

    monitor.reportNetworkError(providerError({ kind: "timeout", retryable: true }, null));
    expect(monitor.getSnapshot()).toBe("offline");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(probe).not.toHaveBeenCalled();

    mockEnv.fireOnline();
    await vi.advanceTimersByTimeAsync(0);
    expect(probe).toHaveBeenCalledOnce();
    expect(monitor.getSnapshot()).toBe("online");
    monitor.dispose();
  });

  it("detaches custom environment listeners and stops timers on dispose", async () => {
    const mockEnv = createMockEnvironment();
    const probe = vi.fn(
      (): Promise<void> =>
        Promise.reject(providerError({ kind: "offline", retryable: true }, null)),
    );
    const monitor = createConnectionMonitor({
      probe,
      initialDelayMs: 1000,
      jitterRatio: 0,
      environment: mockEnv.env,
    });

    expect(mockEnv.listenerCounts()).toEqual({ online: 1, offline: 1, visibility: 1 });
    monitor.reportNetworkError(providerError({ kind: "offline", retryable: true }, null));
    monitor.dispose();

    expect(mockEnv.listenerCounts()).toEqual({ online: 0, offline: 0, visibility: 0 });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(probe).toHaveBeenCalledTimes(0);
  });

  it("ignores non-network provider errors", () => {
    const probe = vi.fn((): Promise<void> => Promise.resolve());
    const monitor = createConnectionMonitor({ probe });

    monitor.reportNetworkError(providerError({ kind: "forbidden", retryable: false }, null));
    expect(monitor.getSnapshot()).toBe("online");
    monitor.dispose();
  });

  it("strips ProviderError cause and stack when logging probe failures", async () => {
    const mockEnv = createMockEnvironment();
    const debug = vi.fn();
    const logger: Logger = { debug, warn: vi.fn(), error: vi.fn() };
    const probeError = providerError(
      { kind: "timeout", retryable: true },
      { header: "SECRET_PROBE_CAUSE_789" },
      { timeoutMs: 5000 },
    );
    const probe = vi.fn((): Promise<void> => Promise.reject(probeError));

    const monitor = createConnectionMonitor({
      probe,
      initialDelayMs: 1000,
      jitterRatio: 0,
      environment: mockEnv.env,
      logger,
    });

    monitor.reportNetworkError(probeError);
    await vi.advanceTimersByTimeAsync(1000);

    expect(debug).toHaveBeenCalledTimes(1);
    const [, fields] = debug.mock.calls[0] as [string, Record<string, unknown>];
    expect(fields["error"]).toEqual({
      kind: "timeout",
      retryable: true,
      message: "timeout (5000 ms)",
      detail: "5000 ms",
    });
    expect(JSON.stringify(fields)).not.toContain("SECRET_PROBE_CAUSE_789");
    expect("cause" in (fields["error"] as object)).toBe(false);
    expect("stack" in (fields["error"] as object)).toBe(false);

    monitor.dispose();
  });

  it("retries a timed-out manual check even when the probe ignores abort", async () => {
    const late = Promise.withResolvers<undefined>();
    const retry = Promise.withResolvers<undefined>();
    const probe = vi
      .fn<(signal: AbortSignal) => Promise<void>>()
      .mockReturnValueOnce(late.promise)
      .mockReturnValueOnce(retry.promise);
    const monitor = createConnectionMonitor({
      probe,
      initialDelayMs: 100,
      probeTimeoutMs: 500,
      jitterRatio: 0,
    });

    monitor.checkNow();
    await vi.advanceTimersByTimeAsync(500);
    expect(probe.mock.calls[0]?.[0].aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(200);
    expect(probe).toHaveBeenCalledTimes(2);

    late.resolve(undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(monitor.getSnapshot()).toBe("reconnecting");

    retry.resolve(undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(monitor.getSnapshot()).toBe("online");
    monitor.dispose();
  });

  it("preserves the new probe timeout and ignores stale results when an earlier probe settles late", async () => {
    const mockEnv = createMockEnvironment();
    const signals: AbortSignal[] = [];
    const deferreds: ReturnType<typeof Promise.withResolvers<undefined>>[] = [];
    const probe = vi.fn(async (signal: AbortSignal): Promise<void> => {
      signals.push(signal);
      const d = Promise.withResolvers<undefined>();
      deferreds.push(d);
      await d.promise;
    });

    const monitor = createConnectionMonitor({
      probe,
      initialDelayMs: 1000,
      probeTimeoutMs: 5000,
      jitterRatio: 0,
      environment: mockEnv.env,
    });

    monitor.reportNetworkError(providerError({ kind: "offline", retryable: true }, null));
    await vi.advanceTimersByTimeAsync(1000);
    expect(probe).toHaveBeenCalledTimes(1);

    // Hide aborts probe 1 (though probe 1's promise has not settled yet), show starts probe 2.
    mockEnv.setHidden(true);
    expect(signals[0]?.aborted).toBe(true);
    mockEnv.setHidden(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(probe).toHaveBeenCalledTimes(2);
    expect(signals[1]?.aborted).toBe(false);

    // Stale probe 1 resolves late: must NOT clear probe 2's timeout or switch state to online.
    deferreds[0]?.resolve(undefined);
    await Promise.resolve();
    await Promise.resolve();
    expect(monitor.getSnapshot()).toBe("reconnecting");

    // Advancing past probe 2's timeout MUST still abort probe 2.
    await vi.advanceTimersByTimeAsync(5000);
    expect(signals[1]?.aborted).toBe(true);

    monitor.dispose();
  });
});

it("a timeout on the group page does not mean the judge is offline", () => {
  const monitor = createConnectionMonitor({
    probe: vi.fn(),
    environment: createMockEnvironment().env,
  });
  monitor.reportNetworkError(
    providerError({ kind: "timeout", retryable: true }, null, {
      requestDiagnostic: {
        source: "publication",
        operation: "hse-group",
        resource: "https://judge.example/hse/261/",
      },
    }),
  );
  expect(monitor.getSnapshot()).toBe("online");
  monitor.dispose();
});

it("a cached variant cannot confirm recovery of the judge", async () => {
  const app = createContestApp({
    provider: createMockProvider(),
    instance: TEST_INSTANCE,
    connectionEnvironment: createMockEnvironment().env,
  });
  const session = createMockSession();
  const status = vi.fn(session.status);
  app.setSession({ ...session, status, variant: { load: () => Promise.resolve([]) } });
  app.connection.reportNetworkError(providerError({ kind: "timeout", retryable: true }, null));
  expect(app.connection.getSnapshot()).toBe("reconnecting");
  await app.runWithSession(
    TEST_CONTEST_REF,
    async (active) => await active.variant?.load(undefined, []),
    { source: "publication" },
  );
  expect(app.connection.getSnapshot()).toBe("reconnecting");
  app.connection.checkNow();
  await vi.waitFor(() => {
    expect(app.connection.getSnapshot()).toBe("online");
  });
  expect(status).toHaveBeenCalledOnce();
  app.dispose();
});
