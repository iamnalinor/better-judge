import { describe, expect, it, vi } from "vitest";

import { type ContestSession, type Logger, problemId, providerError } from "@better-judge/contract";
import {
  BJ_QUERY_PREFIX,
  contestQueryKeys,
  createContestApp,
  createReauthCoordinator,
} from "@better-judge/ui";

import {
  createMockProvider,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
  TEST_USER,
} from "./support/mock-provider.ts";

describe("createReauthCoordinator", () => {
  it("coalesces 3 concurrent sessionExpired requests into one onSessionExpired call", async () => {
    const deferred = Promise.withResolvers<ContestSession>();
    const onSessionExpired = vi.fn(() => deferred.promise);

    const coordinator = createReauthCoordinator({
      provider: createMockProvider(),
      onSessionExpired,
    });

    const expired = providerError({ kind: "sessionExpired", retryable: false }, null);
    const p1 = coordinator.request({ ref: TEST_CONTEST_REF, user: TEST_USER, error: expired });
    const p2 = coordinator.request({ ref: TEST_CONTEST_REF, user: TEST_USER, error: expired });
    const p3 = coordinator.request({ ref: TEST_CONTEST_REF, user: TEST_USER, error: expired });

    expect(onSessionExpired).toHaveBeenCalledTimes(1);

    const freshSession = createMockSession();
    deferred.resolve(freshSession);

    const results = await Promise.all([p1, p2, p3]);
    expect(results).toEqual([freshSession, freshSession, freshSession]);

    coordinator.dispose();
  });

  it("rejects all waiting callers when re-authentication fails instead of hanging", async () => {
    let activeDeferred = Promise.withResolvers<ContestSession>();
    const onSessionExpired = vi.fn(() => activeDeferred.promise);

    const coordinator = createReauthCoordinator({
      provider: createMockProvider(),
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

  it("rejects a replaced prompt with its own session expiration error", async () => {
    const coordinator = createReauthCoordinator({ provider: createMockProvider() });
    const firstError = providerError({ kind: "sessionExpired", retryable: false }, null);
    const secondError = providerError({ kind: "sessionExpired", retryable: false }, null);

    const first = coordinator.request({ ref: TEST_CONTEST_REF, error: firstError });
    const second = coordinator.request({
      ref: { ...TEST_CONTEST_REF, contestId: "another" },
      error: secondError,
    });
    await expect(first).rejects.toBe(firstError);
    coordinator.cancel();
    await expect(second).rejects.toBe(secondError);
    coordinator.dispose();
  });

  it("opens the default modal prompt and resolves waiters on submit or rejects on cancel", async () => {
    const provider = createMockProvider();
    const coordinator = createReauthCoordinator({ provider });
    const expired = providerError({ kind: "sessionExpired", retryable: false }, null);

    const pending = coordinator.request({ ref: TEST_CONTEST_REF, user: TEST_USER, error: expired });
    expect(coordinator.getPrompt()?.ref).toEqual(TEST_CONTEST_REF);

    await coordinator.submit({ login: TEST_USER.login, password: "secret" });
    const session = await pending;
    expect(session.user.login).toBe(TEST_USER.login);
    expect(coordinator.getPrompt()).toBeNull();

    const pendingCancel = coordinator.request({ ref: TEST_CONTEST_REF, error: expired });
    expect(coordinator.getPrompt()).not.toBeNull();
    coordinator.cancel();
    await expect(pendingCancel).rejects.toBe(expired);
    expect(coordinator.getPrompt()).toBeNull();

    coordinator.dispose();
  });

  it("keeps all reauth waiters until the user cancels after invalid credentials", async () => {
    const coordinator = createReauthCoordinator({ provider: createMockProvider() });
    const error = providerError({ kind: "sessionExpired", retryable: false }, null);
    const context = { ref: TEST_CONTEST_REF, error };
    const pending = Promise.allSettled([
      coordinator.request(context),
      coordinator.request(context),
    ]);
    const id = coordinator.getPrompt()?.id;
    await coordinator.submit({ login: "student1", password: "bad" });

    expect(coordinator.getPrompt()).toMatchObject({
      id,
      busy: false,
      error: { kind: "invalidCredentials" },
    });
    coordinator.cancel();
    expect(await pending).toEqual([
      { status: "rejected", reason: error },
      { status: "rejected", reason: error },
    ]);
    coordinator.dispose();
  });

  it("rejects all 3 concurrent waiters and frees the flight key when default provider.login fails", async () => {
    const loginFailure = providerError({ kind: "timeout", retryable: true }, null);
    let loginAttempts = 0;
    const provider = createMockProvider({
      login: (ref, creds) => {
        loginAttempts += 1;
        if (loginAttempts === 1) {
          return Promise.reject(loginFailure);
        }
        return Promise.resolve(
          createMockSession({
            ref,
            user: { id: `u-${creds.login}`, login: creds.login, displayName: creds.login },
          }),
        );
      },
    });
    const coordinator = createReauthCoordinator({ provider });
    const expired = providerError({ kind: "sessionExpired", retryable: false }, null);

    const p1 = coordinator.request({ ref: TEST_CONTEST_REF, user: TEST_USER, error: expired });
    const p2 = coordinator.request({ ref: TEST_CONTEST_REF, user: TEST_USER, error: expired });
    const p3 = coordinator.request({ ref: TEST_CONTEST_REF, user: TEST_USER, error: expired });

    expect(coordinator.getPrompt()).not.toBeNull();
    await coordinator.submit({ login: "alice", password: "wrong" });

    const settled = await Promise.allSettled([p1, p2, p3]);
    const safeTimeout = providerError({ kind: "timeout", retryable: true }, undefined);
    expect(settled).toEqual([
      { status: "rejected", reason: safeTimeout },
      { status: "rejected", reason: safeTimeout },
      { status: "rejected", reason: safeTimeout },
    ]);
    expect(coordinator.getPrompt()).toBeNull();

    // Flight key is released: a subsequent request opens a fresh prompt and succeeds.
    const p4 = coordinator.request({ ref: TEST_CONTEST_REF, user: TEST_USER, error: expired });
    expect(coordinator.getPrompt()).not.toBeNull();
    await coordinator.submit({ login: TEST_USER.login, password: "ok" });
    await expect(p4).resolves.toMatchObject({ user: { login: TEST_USER.login } });

    coordinator.dispose();
  });

  it("clears getPrompt when the last waiter aborts and forwards AbortSignal to provider.login", async () => {
    let capturedSignal: AbortSignal | undefined;
    const loginDeferred = Promise.withResolvers<ContestSession>();
    const provider = createMockProvider({
      login: (_ref, _creds, signal) => {
        capturedSignal = signal;
        return loginDeferred.promise;
      },
    });
    const coordinator = createReauthCoordinator({ provider });
    const expired = providerError({ kind: "sessionExpired", retryable: false }, null);

    const ac1 = new AbortController();
    const p1 = coordinator.request(
      { ref: TEST_CONTEST_REF, user: TEST_USER, error: expired },
      ac1.signal,
    );
    expect(coordinator.getPrompt()).not.toBeNull();

    ac1.abort();
    await expect(p1).rejects.toThrow();
    expect(coordinator.getPrompt()).toBeNull();

    const ac2 = new AbortController();
    const p2 = coordinator.request(
      { ref: TEST_CONTEST_REF, user: TEST_USER, error: expired },
      ac2.signal,
    );
    const submitPromise = coordinator.submit({ login: "alice", password: "pw" });
    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(false);

    ac2.abort();
    await expect(p2).rejects.toThrow();
    expect(capturedSignal?.aborted).toBe(true);
    expect(coordinator.getPrompt()).toBeNull();

    const logout = vi.fn(() => Promise.resolve());
    loginDeferred.resolve(createMockSession({ logout }));
    await submitPromise;
    expect(logout).toHaveBeenCalledExactlyOnceWith();
    coordinator.dispose();
  });

  it("does not cache a synchronous throw from onSessionExpired in flights", async () => {
    const fresh = createMockSession();
    let calls = 0;
    const onSessionExpired = vi.fn(() => {
      calls += 1;
      if (calls === 1) {
        throw new Error("sync boom");
      }
      return Promise.resolve(fresh);
    });
    const coordinator = createReauthCoordinator({
      provider: createMockProvider(),
      onSessionExpired,
    });
    const expired = providerError({ kind: "sessionExpired", retryable: false }, null);

    await expect(coordinator.request({ ref: TEST_CONTEST_REF, error: expired })).rejects.toThrow(
      "sync boom",
    );
    await expect(coordinator.request({ ref: TEST_CONTEST_REF, error: expired })).resolves.toBe(
      fresh,
    );
    expect(onSessionExpired).toHaveBeenCalledTimes(2);

    coordinator.dispose();
  });

  it("projects ProviderError safely into getPrompt without exposing cause or stack", async () => {
    const coordinator = createReauthCoordinator({ provider: createMockProvider() });
    const secretCause = { cookie: "SECRET_PROMPT_CAUSE_123" };
    const expired = providerError({ kind: "sessionExpired", retryable: false }, secretCause, {
      httpStatus: 401,
    });

    const pending = coordinator.request({ ref: TEST_CONTEST_REF, user: TEST_USER, error: expired });
    const prompt = coordinator.getPrompt();

    expect(prompt).not.toBeNull();
    expect(prompt?.error).toEqual({
      kind: "sessionExpired",
      retryable: false,
      message: "sessionExpired (HTTP 401)",
      detail: "HTTP 401",
      diagnostic: "sessionExpired HTTP 401",
    });
    expect("cause" in (prompt?.error ?? {})).toBe(false);
    expect("stack" in (prompt?.error ?? {})).toBe(false);
    expect(JSON.stringify(prompt)).not.toContain("SECRET_PROMPT_CAUSE_123");

    coordinator.cancel();
    try {
      await expect(pending).rejects.toBe(expired);
    } finally {
      coordinator.dispose();
    }
  });

  it("removes a flight from flights immediately when its last waiter aborts so the next request starts fresh", async () => {
    const signals: (AbortSignal | undefined)[] = [];
    const deferreds = [
      Promise.withResolvers<ContestSession>(),
      Promise.withResolvers<ContestSession>(),
    ];
    let calls = 0;
    const onSessionExpired = vi.fn((_ctx: unknown, signal?: AbortSignal) => {
      signals.push(signal);
      const current = deferreds[calls];
      calls += 1;
      // Deliberately ignores AbortSignal to verify flights cleanup does not wait for settlement.
      return current === undefined ? Promise.reject(new Error("unexpected call")) : current.promise;
    });
    const coordinator = createReauthCoordinator({
      provider: createMockProvider(),
      onSessionExpired,
    });
    const expired = providerError({ kind: "sessionExpired", retryable: false }, null);

    const ac1 = new AbortController();
    const p1 = coordinator.request(
      { ref: TEST_CONTEST_REF, user: TEST_USER, error: expired },
      ac1.signal,
    );
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
    expect(signals[0]?.aborted).toBe(false);

    ac1.abort();
    await expect(p1).rejects.toThrow();
    expect(signals[0]?.aborted).toBe(true);

    const p2 = coordinator.request({ ref: TEST_CONTEST_REF, user: TEST_USER, error: expired });
    expect(onSessionExpired).toHaveBeenCalledTimes(2);
    expect(signals[1]?.aborted).toBe(false);

    const freshSession = createMockSession();
    deferreds[1]?.resolve(freshSession);
    await expect(p2).resolves.toBe(freshSession);

    deferreds[0]?.resolve(createMockSession());
    coordinator.dispose();
  });
});

describe("createContestApp", () => {
  it("probes only the active user after a session switch", async () => {
    const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
    const first = createMockSession();
    const active = createMockSession({ user: { ...TEST_USER, id: "another-user" } });
    const firstStatus = vi.spyOn(first, "status");
    const activeStatus = vi.spyOn(active, "status");
    app.setSession(first);
    app.setSession(active);

    app.connection.checkNow();
    await vi.waitFor(() => {
      expect(app.connection.getSnapshot()).toBe("online");
    });
    expect(firstStatus).not.toHaveBeenCalled();
    expect(activeStatus).toHaveBeenCalledOnce();
    app.dispose();
  });

  it("restores online on a foreground expiry before reauth without retrying a mutation", async () => {
    const expired = providerError({ kind: "sessionExpired", retryable: false }, null);
    const fresh = createMockSession();
    const refreshed = Promise.withResolvers<ContestSession>();
    const onSessionExpired = vi.fn(() => refreshed.promise);
    const app = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
      onSessionExpired,
    });
    app.setSession(createMockSession());
    app.connection.reportNetworkError(providerError({ kind: "timeout", retryable: true }, null));
    const task = vi.fn(() => Promise.reject(expired));
    const result = app.runWithSession(TEST_CONTEST_REF, task);

    await Promise.resolve();
    expect(onSessionExpired).toHaveBeenCalledOnce();
    expect(app.connection.getSnapshot()).toBe("online");

    refreshed.resolve(fresh);
    await expect(result).rejects.toBe(expired);
    expect(task).toHaveBeenCalledOnce();
    app.dispose();
  });

  it("recognizes reachability on an expired probe without opening background reauthentication", async () => {
    const expired = providerError({ kind: "sessionExpired", retryable: false }, null);
    const fresh = createMockSession();
    const onSessionExpired = vi.fn(() => Promise.resolve(fresh));
    const app = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
      onSessionExpired,
    });
    const status = vi.fn(() => Promise.reject(expired));
    app.setSession(createMockSession({ status }));

    app.connection.checkNow();
    await vi.waitFor(() => {
      expect(app.connection.getSnapshot()).toBe("online");
    });
    expect(status).toHaveBeenCalledOnce();
    expect(onSessionExpired).not.toHaveBeenCalled();

    await expect(
      app.runWithSession(TEST_CONTEST_REF, (session) => session.status(), {
        retryOnSessionExpired: true,
      }),
    ).resolves.toMatchObject({ ref: TEST_CONTEST_REF });
    expect(onSessionExpired).toHaveBeenCalledOnce();
    expect(app.getSession(TEST_CONTEST_REF)).toBe(fresh);
    app.dispose();
  });

  it("isolates sessions and cache entries on distinct entry paths", async () => {
    const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
    const archive = {
      ...TEST_CONTEST_REF,
      instance: { ...TEST_INSTANCE, entryPath: "/archive" },
    };
    const currentSession = createMockSession();
    const archivedSession = createMockSession({ ref: archive });
    const key = contestQueryKeys.status(TEST_CONTEST_REF, currentSession.user.id);
    const archiveKey = contestQueryKeys.status(archive, archivedSession.user.id);

    app.setSession(currentSession);
    app.setSession(archivedSession);
    app.queryClient.setQueryData(key, "current");
    app.queryClient.setQueryData(archiveKey, "archived");

    expect(app.getSession(TEST_CONTEST_REF)).toBe(currentSession);
    expect(app.getSession(archive)).toBe(archivedSession);
    expect(app.queryClient.getQueryData(key)).toBe("current");

    await app.logout(TEST_CONTEST_REF);
    expect(app.getSession(TEST_CONTEST_REF)).toBeUndefined();
    expect(app.getSession(archive)).toBe(archivedSession);
    expect(app.queryClient.getQueryData(key)).toBeUndefined();
    expect(app.queryClient.getQueryData(archiveKey)).toBe("archived");
    app.dispose();
  });

  it("keeps embedded separators in contest IDs and user IDs distinct", () => {
    const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
    const first = createMockSession({
      ref: { ...TEST_CONTEST_REF, contestId: "a" },
      user: { ...TEST_USER, id: "b\0c" },
    });
    const second = createMockSession({
      ref: { ...TEST_CONTEST_REF, contestId: "a\0b" },
      user: { ...TEST_USER, id: "c" },
    });

    app.setSession(first);
    app.setSession(second);
    expect(app.getSession(first.ref, first.user.id)).toBe(first);
    expect(app.getSession(second.ref, second.user.id)).toBe(second);
    app.dispose();
  });

  it("defaults QueryClient mutations to retry: false and prefixes all query keys with bj", () => {
    const app = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
    });

    expect(app.queryClient.getDefaultOptions().mutations?.retry).toBe(false);
    expect(contestQueryKeys.all[0]).toBe(BJ_QUERY_PREFIX);
    expect(contestQueryKeys.status(TEST_CONTEST_REF, "u1")[0]).toBe(BJ_QUERY_PREFIX);
    expect(contestQueryKeys.runs(TEST_CONTEST_REF, "u1")[0]).toBe(BJ_QUERY_PREFIX);

    app.dispose();
  });

  it("separates contestQueryKeys.runs for all runs vs problemId('all')", () => {
    const allRunsKey = contestQueryKeys.runs(TEST_CONTEST_REF, "u1");
    const problemAllKey = contestQueryKeys.runs(TEST_CONTEST_REF, "u1", problemId("all"));

    expect(allRunsKey).not.toEqual(problemAllKey);
    expect(allRunsKey.at(-1)).toBe("all");
    expect(problemAllKey.slice(-2)).toEqual(["problem", problemId("all")]);
  });

  it("does not retry runWithSession by default and retries idempotent reads only on explicit opt-in", async () => {
    const fresh = createMockSession();
    const onSessionExpired = vi.fn(() => Promise.resolve(fresh));
    const app = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
      onSessionExpired,
    });

    const initial = createMockSession();
    app.setSession(initial);

    // Safe default: non-idempotent mutations such as submit must NEVER retry automatically.
    const expired = providerError({ kind: "sessionExpired", retryable: false }, null);
    let submitCalls = 0;
    await expect(
      app.runWithSession(TEST_CONTEST_REF, () => {
        submitCalls += 1;
        return Promise.reject(expired);
      }),
    ).rejects.toBe(expired);
    expect(submitCalls).toBe(1);
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
    expect(app.getSession(TEST_CONTEST_REF)).toBe(fresh);

    // Explicit opt-in for idempotent reads retries once with the refreshed session.
    const secondFresh = createMockSession();
    onSessionExpired.mockResolvedValueOnce(secondFresh);
    let readAttempts = 0;
    const value = await app.runWithSession(
      TEST_CONTEST_REF,
      (session) => {
        readAttempts += 1;
        return session === fresh ? Promise.reject(expired) : Promise.resolve("ok");
      },
      { retryOnSessionExpired: true },
    );

    expect(value).toBe("ok");
    expect(readAttempts).toBe(2);
    expect(onSessionExpired).toHaveBeenCalledTimes(2);
    expect(app.getSession(TEST_CONTEST_REF)).toBe(secondFresh);

    app.dispose();
  });

  it("invalidates pending reauth on logout and never resurrects a logged-out session", async () => {
    const lateLogin = Promise.withResolvers<ContestSession>();
    const provider = createMockProvider({
      login: () => lateLogin.promise,
    });
    const app = createContestApp({
      provider,
      instance: TEST_INSTANCE,
    });

    const initial = createMockSession();
    app.setSession(initial);

    const expired = providerError({ kind: "sessionExpired", retryable: false }, null);
    const runPromise = app.runWithSession(TEST_CONTEST_REF, () => Promise.reject(expired), {
      retryOnSessionExpired: true,
    });

    // Wait for reauth prompt to open.
    await Promise.resolve();
    expect(app.reauth.getPrompt()).not.toBeNull();
    const submitPromise = app.reauth.submit({ login: "student1", password: "pw" });

    // Logout while provider.login is still in-flight.
    await app.logout(TEST_CONTEST_REF);
    expect(app.getSession(TEST_CONTEST_REF)).toBeUndefined();
    expect(app.reauth.getPrompt()).toBeNull();
    await expect(runPromise).rejects.toBe(expired);

    // Late resolution must NOT resurrect the logged-out session.
    lateLogin.resolve(createMockSession());
    await submitPromise;
    await Promise.resolve();
    expect(app.getSession(TEST_CONTEST_REF)).toBeUndefined();

    app.dispose();
  });

  it("does not overwrite a switched user session when an earlier user's reauth resolves late", async () => {
    const lateReauth = Promise.withResolvers<ContestSession>();
    const onSessionExpired = vi.fn(() => lateReauth.promise);
    const app = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
      onSessionExpired,
    });

    const userA = { id: "user-a", login: "alice", displayName: "Alice" };
    const userB = { id: "user-b", login: "bob", displayName: "Bob" };
    const sessionA = createMockSession({ user: userA });
    const sessionB = createMockSession({ user: userB });
    app.setSession(sessionA);

    const expired = providerError({ kind: "sessionExpired", retryable: false }, null);
    const runA = app.runWithSession(TEST_CONTEST_REF, () => Promise.reject(expired), {
      retryOnSessionExpired: true,
    });

    await Promise.resolve();
    expect(onSessionExpired).toHaveBeenCalledTimes(1);

    // Exercise the runner's identity check independently of coordinator cancellation.
    const invalidate = vi.spyOn(app.reauth, "invalidate").mockImplementationOnce(() => undefined);
    app.setSession(sessionB);
    expect(invalidate).toHaveBeenCalledWith(TEST_CONTEST_REF);

    lateReauth.resolve(createMockSession({ user: userA }));
    await expect(runA).rejects.toBe(expired);
    expect(app.getSession(TEST_CONTEST_REF)).toBe(sessionB);

    app.dispose();
  });

  it("reuses an already-refreshed session when a second stale request fails later without extra login", async () => {
    const session1 = createMockSession();
    const session2 = createMockSession();
    const onSessionExpired = vi.fn(() => Promise.resolve(session2));
    const app = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
      onSessionExpired,
    });
    app.setSession(session1);

    const expired = providerError({ kind: "sessionExpired", retryable: false }, null);
    const gate = Promise.withResolvers<undefined>();

    // Start two concurrent reads on session1.
    const req1 = app.runWithSession(
      TEST_CONTEST_REF,
      (session) => (session === session1 ? Promise.reject(expired) : Promise.resolve("r1")),
      { retryOnSessionExpired: true },
    );

    const req2 = app.runWithSession(
      TEST_CONTEST_REF,
      async (session) => {
        if (session === session1) {
          await gate.promise;
          throw expired;
        }
        return "r2";
      },
      { retryOnSessionExpired: true },
    );

    // Request 1 expires and refreshes session1 -> session2.
    await expect(req1).resolves.toBe("r1");
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
    expect(app.getSession(TEST_CONTEST_REF)).toBe(session2);

    // Now request 2 (still holding session1) fails with sessionExpired AFTER refresh.
    gate.resolve(undefined);
    await expect(req2).resolves.toBe("r2");
    expect(onSessionExpired).toHaveBeenCalledTimes(1);

    app.dispose();
  });

  it("strips ProviderError cause and stack when logging logout failures", async () => {
    const warn = vi.fn();
    const logger: Logger = { debug: vi.fn(), warn, error: vi.fn() };
    const logoutError = providerError(
      { kind: "offline", retryable: true },
      { cookie: "SECRET_LOGOUT_CAUSE_456" },
      { httpStatus: 502, userMessage: "Текст только для участника" },
    );
    const app = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
      logger,
    });
    app.setSession(createMockSession({ logout: () => Promise.reject(logoutError) }));

    await app.logout(TEST_CONTEST_REF);

    expect(warn).toHaveBeenCalledTimes(1);
    const [, fields] = warn.mock.calls[0] as [string, Record<string, unknown>];
    expect(fields["error"]).toEqual({
      kind: "offline",
      retryable: true,
      message: "offline (HTTP 502)",
      detail: "HTTP 502",
    });
    expect(JSON.stringify(fields)).not.toContain("SECRET_LOGOUT_CAUSE_456");
    expect("cause" in (fields["error"] as object)).toBe(false);
    expect("stack" in (fields["error"] as object)).toBe(false);

    app.dispose();
  });

  it("redacts raw error.message from non-ProviderError failures during logout", async () => {
    const warn = vi.fn();
    const logger: Logger = { debug: vi.fn(), warn, error: vi.fn() };
    const transportError = new Error(
      "Fetch failed: https://judge.example.test/cgi-bin/new-client?SID=SECRET_SID_999",
    );
    const app = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
      logger,
    });
    app.setSession(createMockSession({ logout: () => Promise.reject(transportError) }));

    await app.logout(TEST_CONTEST_REF);

    expect(warn).toHaveBeenCalledTimes(1);
    const [, fields] = warn.mock.calls[0] as [string, Record<string, unknown>];
    expect(fields["error"]).toEqual({
      name: "Error",
      message: "Unexpected error",
    });
    expect(JSON.stringify(fields)).not.toContain("SECRET_SID_999");
    expect(JSON.stringify(fields)).not.toContain("SID=");

    app.dispose();
  });

  it("rejects reauth and does not retry when a different user or contest ref logs in", async () => {
    const app = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
    });
    const alice = { id: "u-alice", login: "alice", displayName: "Alice" };
    const sessionA = createMockSession({ user: alice });
    app.setSession(sessionA);

    const expired = providerError({ kind: "sessionExpired", retryable: false }, null);
    const taskForAlice = vi.fn((session: ContestSession) =>
      session === sessionA
        ? Promise.reject(expired)
        : Promise.resolve(`data-of-${session.user.id}`),
    );
    const runAlice = app.runWithSession(TEST_CONTEST_REF, taskForAlice, {
      retryOnSessionExpired: true,
    });

    await Promise.resolve();
    expect(app.reauth.getPrompt()).not.toBeNull();
    await app.reauth.submit({ login: "bob", password: "secret" });
    expect(app.reauth.getPrompt()?.sessionMismatch).toBe(true);
    app.reauth.cancel();

    await expect(runAlice).rejects.toBe(expired);
    expect(taskForAlice).toHaveBeenCalledTimes(1);
    expect(app.getSession(TEST_CONTEST_REF)).toBe(sessionA);
    app.dispose();

    const otherContestRef = { instance: TEST_INSTANCE, contestId: "9999" };
    const mismatchedApp = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
      onSessionExpired: () =>
        Promise.resolve(createMockSession({ ref: otherContestRef, user: alice })),
    });
    mismatchedApp.setSession(sessionA);

    const taskWrongRef = vi.fn((session: ContestSession) =>
      session === sessionA ? Promise.reject(expired) : Promise.resolve("wrong-contest-data"),
    );
    await expect(
      mismatchedApp.runWithSession(TEST_CONTEST_REF, taskWrongRef, {
        retryOnSessionExpired: true,
      }),
    ).rejects.toBe(expired);
    expect(taskWrongRef).toHaveBeenCalledTimes(1);
    expect(mismatchedApp.getSession(TEST_CONTEST_REF)).toBe(sessionA);
    mismatchedApp.dispose();
  });

  it.each(["reauthentication", "retry"] as const)(
    "reports a network failure during %s without repeating the task",
    async (stage) => {
      const expired = providerError({ kind: "sessionExpired", retryable: false }, null);
      const timeout = providerError({ kind: "timeout", retryable: true }, null);
      const app = createContestApp({
        provider: createMockProvider(),
        instance: TEST_INSTANCE,
        onSessionExpired: () =>
          stage === "reauthentication"
            ? Promise.reject(timeout)
            : Promise.resolve(createMockSession()),
      });
      app.setSession(createMockSession());
      const task = vi.fn().mockRejectedValueOnce(expired).mockRejectedValueOnce(timeout);

      await expect(
        app.runWithSession(TEST_CONTEST_REF, task, { retryOnSessionExpired: true }),
      ).rejects.toBe(timeout);
      expect(app.connection.getSnapshot()).toBe("reconnecting");
      expect(task).toHaveBeenCalledTimes(stage === "reauthentication" ? 1 : 2);
      app.dispose();
    },
  );

  it("asks a function's opt-in once the session has expired, not when the read starts", async () => {
    const expired = providerError({ kind: "sessionExpired", retryable: false }, null);
    const app = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
      onSessionExpired: () => Promise.resolve(createMockSession()),
    });
    app.setSession(createMockSession());
    const task = vi.fn().mockRejectedValueOnce(expired).mockResolvedValue("data");
    const isOptedIn = vi.fn(() => true);

    await expect(
      app.runWithSession(TEST_CONTEST_REF, task, { retryOnSessionExpired: isOptedIn }),
    ).resolves.toBe("data");
    expect(isOptedIn).toHaveBeenCalledTimes(1);
    expect(task).toHaveBeenCalledTimes(2);

    isOptedIn.mockReturnValue(false);
    task.mockRejectedValueOnce(expired);
    await expect(
      app.runWithSession(TEST_CONTEST_REF, task, { retryOnSessionExpired: isOptedIn }),
    ).rejects.toBe(expired);
    expect(isOptedIn).toHaveBeenCalledTimes(2);
    expect(task).toHaveBeenCalledTimes(3);
    app.dispose();
  });

  it("does not invoke the retry task if logout happens between session recovery and retry", async () => {
    const initial = createMockSession();
    const fresh = createMockSession();
    const app = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
      onSessionExpired: () => Promise.resolve(fresh),
    });
    app.setSession(initial);

    app.subscribeSessions(() => {
      if (app.getSession(TEST_CONTEST_REF) === fresh) {
        void app.logout(TEST_CONTEST_REF);
      }
    });

    const expired = providerError({ kind: "sessionExpired", retryable: false }, null);
    const task = vi.fn((session: ContestSession) =>
      session === initial ? Promise.reject(expired) : Promise.resolve("should-not-run"),
    );

    await expect(
      app.runWithSession(TEST_CONTEST_REF, task, { retryOnSessionExpired: true }),
    ).rejects.toBe(expired);
    expect(task).toHaveBeenCalledTimes(1);
    expect(app.getSession(TEST_CONTEST_REF)).toBeUndefined();

    app.dispose();
  });
});
