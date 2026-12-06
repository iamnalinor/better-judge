import { describe, expect, it, vi } from "vitest";

import { type ContestSession, providerError } from "@better-judge/contract";
import {
  BJ_QUERY_PREFIX,
  contestQueryKeys,
  createContestApp,
  createReauthCoordinator,
} from "@better-judge/ui";

import {
  createStubProvider,
  createStubSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
  TEST_USER,
} from "./support/stub-provider.ts";

describe("createReauthCoordinator", () => {
  it("coalesces 3 concurrent sessionExpired requests into one onSessionExpired call", async () => {
    const deferred = Promise.withResolvers<ContestSession>();
    const onSessionExpired = vi.fn(() => deferred.promise);

    const coordinator = createReauthCoordinator({
      provider: createStubProvider(),
      onSessionExpired,
    });

    const expired = providerError({ kind: "sessionExpired", retryable: false }, null);
    const p1 = coordinator.request({ ref: TEST_CONTEST_REF, user: TEST_USER, error: expired });
    const p2 = coordinator.request({ ref: TEST_CONTEST_REF, user: TEST_USER, error: expired });
    const p3 = coordinator.request({ ref: TEST_CONTEST_REF, user: TEST_USER, error: expired });

    expect(onSessionExpired).toHaveBeenCalledTimes(1);

    const freshSession = createStubSession();
    deferred.resolve(freshSession);

    const results = await Promise.all([p1, p2, p3]);
    expect(results).toEqual([freshSession, freshSession, freshSession]);

    coordinator.dispose();
  });

  it("rejects all waiting callers when re-authentication fails instead of hanging", async () => {
    let activeDeferred = Promise.withResolvers<ContestSession>();
    const onSessionExpired = vi.fn(() => activeDeferred.promise);

    const coordinator = createReauthCoordinator({
      provider: createStubProvider(),
      onSessionExpired,
    });

    const expired = providerError({ kind: "sessionExpired", retryable: false }, null);
    const p1 = coordinator.request({ ref: TEST_CONTEST_REF, error: expired });
    const p2 = coordinator.request({ ref: TEST_CONTEST_REF, error: expired });
    const p3 = coordinator.request({ ref: TEST_CONTEST_REF, error: expired });

    const failure = providerError({ kind: "invalidCredentials", retryable: false }, null);
    activeDeferred.reject(failure);

    const settled = await Promise.allSettled([p1, p2, p3]);
    expect(settled).toEqual([
      { status: "rejected", reason: failure },
      { status: "rejected", reason: failure },
      { status: "rejected", reason: failure },
    ]);

    // A subsequent attempt after failure starts a new single-flight.
    activeDeferred = Promise.withResolvers<ContestSession>();
    const p4 = coordinator.request({ ref: TEST_CONTEST_REF, error: expired });
    expect(onSessionExpired).toHaveBeenCalledTimes(2);
    activeDeferred.reject(failure);
    await expect(p4).rejects.toBe(failure);

    coordinator.dispose();
  });

  it("opens the default modal prompt and resolves waiters on submit or rejects on cancel", async () => {
    const provider = createStubProvider();
    const coordinator = createReauthCoordinator({ provider });
    const expired = providerError({ kind: "sessionExpired", retryable: false }, null);

    const pending = coordinator.request({ ref: TEST_CONTEST_REF, user: TEST_USER, error: expired });
    expect(coordinator.getPrompt()?.ref).toEqual(TEST_CONTEST_REF);

    await coordinator.submit({ login: "alice", password: "secret" });
    const session = await pending;
    expect(session.user.login).toBe("alice");
    expect(coordinator.getPrompt()).toBeNull();

    const pendingCancel = coordinator.request({ ref: TEST_CONTEST_REF, error: expired });
    expect(coordinator.getPrompt()).not.toBeNull();
    coordinator.cancel();
    await expect(pendingCancel).rejects.toBe(expired);
    expect(coordinator.getPrompt()).toBeNull();

    coordinator.dispose();
  });
});

describe("createContestApp", () => {
  it("defaults QueryClient mutations to retry: false and prefixes all query keys with bj", () => {
    const app = createContestApp({
      provider: createStubProvider(),
      instance: TEST_INSTANCE,
    });

    expect(app.queryClient.getDefaultOptions().mutations?.retry).toBe(false);
    expect(contestQueryKeys.all[0]).toBe(BJ_QUERY_PREFIX);
    expect(contestQueryKeys.status(TEST_CONTEST_REF, "u1")[0]).toBe(BJ_QUERY_PREFIX);
    expect(contestQueryKeys.runs(TEST_CONTEST_REF, "u1")[0]).toBe(BJ_QUERY_PREFIX);

    app.dispose();
  });

  it("refreshes expired sessions once for reads and never retries when retryOnSessionExpired is false", async () => {
    const fresh = createStubSession();
    const onSessionExpired = vi.fn(() => Promise.resolve(fresh));
    const app = createContestApp({
      provider: createStubProvider(),
      instance: TEST_INSTANCE,
      onSessionExpired,
    });

    const initial = createStubSession();
    app.setSession(initial);

    let attempts = 0;
    const value = await app.runWithSession(TEST_CONTEST_REF, (session) => {
      attempts += 1;
      return session === initial
        ? Promise.reject(providerError({ kind: "sessionExpired", retryable: false }, null))
        : Promise.resolve("ok");
    });

    expect(value).toBe("ok");
    expect(attempts).toBe(2);
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
    expect(app.getSession(TEST_CONTEST_REF)).toBe(fresh);

    // Non-idempotent submit path must never retry automatically.
    const expired = providerError({ kind: "sessionExpired", retryable: false }, null);
    let submitCalls = 0;
    await expect(
      app.runWithSession(
        TEST_CONTEST_REF,
        () => {
          submitCalls += 1;
          return Promise.reject(expired);
        },
        { retryOnSessionExpired: false },
      ),
    ).rejects.toBe(expired);
    expect(submitCalls).toBe(1);

    app.dispose();
  });
});
