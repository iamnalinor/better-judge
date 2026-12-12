import { describe, expect, it, vi } from "vitest";

import {
  type ContestProvider,
  type ContestSession,
  isProviderError,
  providerError,
} from "@better-judge/contract";
import {
  contestQueryKeys,
  createContestApp,
  createReauthCoordinator,
  type OnSessionExpired,
} from "@better-judge/ui";

import { createMockCredentialStore, createMockLogger } from "./support/mock-credentials.ts";
import {
  createMockProvider,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
  TEST_USER,
} from "./support/mock-provider.ts";
import { declined, expired, refused, trackPrompts } from "./support/reauth-testing.ts";

const PASSWORD = "new-secret";

describe("createReauthCoordinator with a password manager", () => {
  it("offers a password typed into the dialog to the password manager once the judge accepted it", async () => {
    const credentials = createMockCredentialStore();
    // The judge confirms the canonical login, which differs in case from what was typed.
    const login = vi.fn<ContestProvider["login"]>((ref) =>
      Promise.resolve(createMockSession({ ref })),
    );
    const coordinator = createReauthCoordinator({
      provider: createMockProvider({ login }),
      credentials,
    });
    const prompts = trackPrompts(coordinator);
    const pending = coordinator.request({
      ref: TEST_CONTEST_REF,
      user: TEST_USER,
      error: expired(),
    });
    await prompts.opened;

    await coordinator.submit({ login: "Student1", password: PASSWORD });
    await pending;

    expect(credentials.store).toHaveBeenCalledExactlyOnceWith({
      login: TEST_USER.login,
      password: PASSWORD,
    });
    expect(credentials.get).not.toHaveBeenCalled();
    expect(credentials.preventSilentAccess).not.toHaveBeenCalled();
    coordinator.dispose();
  });

  it("keeps the signed-in state and logs the refusal without the password when the password manager refuses", async () => {
    const credentials = createMockCredentialStore();
    credentials.store.mockRejectedValue(
      providerError({ kind: "protocol", retryable: false }, PASSWORD, { reason: PASSWORD }),
    );
    const logger = createMockLogger();
    const coordinator = createReauthCoordinator({
      provider: createMockProvider(),
      credentials,
      logger,
    });
    const prompts = trackPrompts(coordinator);
    const pending = coordinator.request({
      ref: TEST_CONTEST_REF,
      user: TEST_USER,
      error: expired(),
    });
    await prompts.opened;

    await coordinator.submit({ login: TEST_USER.login, password: PASSWORD });

    await expect(pending).resolves.toMatchObject({ user: { login: TEST_USER.login } });
    expect(coordinator.getPrompt()).toBeNull();
    expect(logger.text()).toContain("Credential store failed");
    expect(logger.text()).not.toContain(PASSWORD);
    coordinator.dispose();
  });

  it("does not offer the password when the judge refuses it", async () => {
    const credentials = createMockCredentialStore();
    const login = vi.fn<ContestProvider["login"]>(() => Promise.reject(refused()));
    const coordinator = createReauthCoordinator({
      provider: createMockProvider({ login }),
      credentials,
    });
    const prompts = trackPrompts(coordinator);
    const error = expired();
    const pending = coordinator.request({ ref: TEST_CONTEST_REF, error });
    await prompts.opened;

    await coordinator.submit({ login: TEST_USER.login, password: PASSWORD });

    expect(credentials.store).not.toHaveBeenCalled();
    expect(coordinator.getPrompt()).toMatchObject({
      busy: false,
      error: { kind: "invalidCredentials" },
    });
    coordinator.cancel();
    await expect(pending).rejects.toBe(error);
    coordinator.dispose();
  });

  it("does not offer the password when the dialog is closed while the judge is still answering", async () => {
    const credentials = createMockCredentialStore();
    const answering = Promise.withResolvers<ContestSession>();
    const login = vi.fn<ContestProvider["login"]>(() => answering.promise);
    const coordinator = createReauthCoordinator({
      provider: createMockProvider({ login }),
      credentials,
    });
    const prompts = trackPrompts(coordinator);
    const error = expired();
    const pending = coordinator.request({ ref: TEST_CONTEST_REF, error });
    await prompts.opened;

    const submitting = coordinator.submit({ login: TEST_USER.login, password: PASSWORD });
    coordinator.cancel();
    await expect(pending).rejects.toBe(error);
    const logout = vi.fn(() => Promise.resolve());
    answering.resolve(createMockSession({ logout }));
    await submitting;

    expect(logout).toHaveBeenCalledExactlyOnceWith();

    expect(credentials.store).not.toHaveBeenCalled();
    expect(coordinator.getPrompt()).toBeNull();
    coordinator.dispose();
  });
});

describe("createContestApp with a password manager", () => {
  it("hands the password manager to the host", () => {
    const credentials = createMockCredentialStore();
    const withStore = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
      credentials,
    });
    const withoutStore = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
    });

    expect(withStore.credentials).toBe(credentials);
    expect(withoutStore.credentials).toBeUndefined();
    withStore.dispose();
    withoutStore.dispose();
  });

  it("tells the password manager to stop signing in silently on an explicit logout and clears the contest cache", async () => {
    const credentials = createMockCredentialStore();
    const app = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
      credentials,
    });
    const session = createMockSession({ logout: vi.fn(() => Promise.resolve()) });
    app.setSession(session);
    const { queryClient } = app;
    const statusKey = contestQueryKeys.status(TEST_CONTEST_REF, TEST_USER.id);
    const runsKey = contestQueryKeys.runs(TEST_CONTEST_REF, TEST_USER.id);
    const contestInfoKey = contestQueryKeys.contestInfo(TEST_CONTEST_REF);
    queryClient.setQueryData(statusKey, "cached");
    queryClient.setQueryData(runsKey, "cached");
    queryClient.setQueryData(contestInfoKey, "public");

    await app.logout(TEST_CONTEST_REF);

    expect(session.logout).toHaveBeenCalledTimes(1);
    expect(credentials.preventSilentAccess).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(statusKey)).toBeUndefined();
    expect(queryClient.getQueryData(runsKey)).toBeUndefined();
    // Contest information is public and does not depend on the session.
    expect(queryClient.getQueryData(contestInfoKey)).toBe("public");
    expect(credentials.store).not.toHaveBeenCalled();
    expect(credentials.get).not.toHaveBeenCalled();
    app.dispose();
  });

  it("ends every contest on a sign-out everywhere and still stops silent sign-in when the judge cannot be told", async () => {
    const credentials = createMockCredentialStore();
    const logger = createMockLogger();
    const app = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
      credentials,
      logger,
    });
    const unreachable = createMockSession({
      logout: () => Promise.reject(new Error("judge unreachable")),
    });
    const otherContest = { ...TEST_CONTEST_REF, contestId: "2402" };
    const reachable = createMockSession({
      ref: otherContest,
      logout: vi.fn(() => Promise.resolve()),
    });
    app.setSession(unreachable);
    app.setSession(reachable);

    await app.logoutAll();

    expect(app.getSession(TEST_CONTEST_REF)).toBeUndefined();
    expect(app.getSession(otherContest)).toBeUndefined();
    expect(reachable.logout).toHaveBeenCalledTimes(1);
    expect(credentials.preventSilentAccess).toHaveBeenCalledTimes(1);
    expect(logger.text()).toContain("Session logout failed");
    expect(logger.text()).not.toContain("judge unreachable");
    app.dispose();
  });

  it("does not stop silent sign-in when the session was restored silently", async () => {
    const credentials = createMockCredentialStore();
    const onSessionExpired = vi.fn<OnSessionExpired>(() => Promise.resolve(createMockSession()));
    const app = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
      credentials,
      onSessionExpired,
    });
    const initial = createMockSession();
    app.setSession(initial);
    // The read fails on the expired session only; it is not repeated after the one retry.
    const read = vi.fn((session: ContestSession) =>
      session === initial ? Promise.reject(expired()) : Promise.resolve("ok"),
    );

    await expect(
      app.runWithSession(TEST_CONTEST_REF, read, { retryOnSessionExpired: true }),
    ).resolves.toBe("ok");

    expect(read).toHaveBeenCalledTimes(2);
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
    expect(credentials.preventSilentAccess).not.toHaveBeenCalled();
    app.dispose();
  });

  it("keeps the login failure classification but no provider secrets in the query cache", async () => {
    const marker = "SECRET_LOGIN_CAUSE_123";
    const failure = providerError(
      { kind: "offline", retryable: true },
      { request: { password: marker } },
      { reason: marker },
    );
    const app = createContestApp({
      provider: createMockProvider({ login: () => Promise.reject(failure) }),
      instance: TEST_INSTANCE,
    });
    app.setSession(createMockSession());
    const prompts = trackPrompts(app.reauth);
    const queryKey = contestQueryKeys.status(TEST_CONTEST_REF, TEST_USER.id);
    const result = app.queryClient.query({
      queryKey,
      queryFn: () =>
        app.runWithSession(TEST_CONTEST_REF, () => Promise.reject(expired()), {
          retryOnSessionExpired: true,
        }),
      retry: false,
    });
    await prompts.opened;
    await app.reauth.submit({ login: TEST_USER.login, password: marker });

    await expect(result).rejects.toMatchObject({ kind: "offline", retryable: true });
    const cached = app.queryClient.getQueryState(queryKey)?.error;
    expect(isProviderError(cached)).toBe(true);
    expect(cached?.cause).toBeUndefined();
    expect(cached?.message).not.toContain(marker);
    expect(cached?.stack).not.toContain(marker);
    expect(app.connection.getSnapshot()).toBe("reconnecting");
    app.dispose();
  });

  it("discards a login resolved immediately after the last read aborts", async () => {
    const credentials = createMockCredentialStore();
    const answering = Promise.withResolvers<ContestSession>();
    const app = createContestApp({
      provider: createMockProvider({ login: () => answering.promise }),
      instance: TEST_INSTANCE,
      credentials,
    });
    const initial = createMockSession();
    app.setSession(initial);
    const prompts = trackPrompts(app.reauth);
    const controller = new AbortController();
    const read = vi.fn(() => Promise.reject(expired()));
    const run = app.runWithSession(TEST_CONTEST_REF, read, {
      retryOnSessionExpired: true,
      signal: controller.signal,
    });
    await prompts.opened;
    const submitting = app.reauth.submit({ login: TEST_USER.login, password: PASSWORD });
    const logout = vi.fn(() => Promise.resolve());

    controller.abort();
    answering.resolve(createMockSession({ logout }));
    await expect(run).rejects.toMatchObject({ name: "AbortError" });
    await submitting;

    expect(read).toHaveBeenCalledOnce();
    expect.soft(app.getSession(TEST_CONTEST_REF)).toBe(initial);
    expect.soft(credentials.store).not.toHaveBeenCalled();
    expect(logout).toHaveBeenCalledExactlyOnceWith();
    expect(app.reauth.getPrompt()).toBeNull();
    app.dispose();
  });

  it("keeps the shared login alive when only one of two reads aborts", async () => {
    const credentials = createMockCredentialStore();
    const answering = Promise.withResolvers<ContestSession>();
    const login = vi.fn<ContestProvider["login"]>(() => answering.promise);
    const app = createContestApp({
      provider: createMockProvider({ login }),
      instance: TEST_INSTANCE,
      credentials,
    });
    const initial = createMockSession();
    app.setSession(initial);
    const prompts = trackPrompts(app.reauth);
    const controller = new AbortController();
    const read = (session: ContestSession) =>
      session === initial ? Promise.reject(expired()) : Promise.resolve("ok");
    const first = app.runWithSession(TEST_CONTEST_REF, read, {
      retryOnSessionExpired: true,
      signal: controller.signal,
    });
    const second = app.runWithSession(TEST_CONTEST_REF, read, { retryOnSessionExpired: true });
    await prompts.opened;
    const submitting = app.reauth.submit({ login: TEST_USER.login, password: PASSWORD });

    controller.abort();
    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    const fresh = createMockSession();
    answering.resolve(fresh);
    await submitting;

    await expect(second).resolves.toBe("ok");
    expect(login).toHaveBeenCalledOnce();
    expect(app.getSession(TEST_CONTEST_REF)).toBe(fresh);
    expect(credentials.store).toHaveBeenCalledOnce();
    app.dispose();
  });

  it.each([
    { user: { ...TEST_USER, id: "another-user", login: "another-login" } },
    { ref: { ...TEST_CONTEST_REF, contestId: "another-contest" } },
  ])(
    "allows another login while the mismatched session logs out and saves only after adoption",
    async (overrides) => {
      const credentials = createMockCredentialStore();
      const logger = createMockLogger();
      const closing = Promise.withResolvers<undefined>();
      const logout = vi.fn(() => closing.promise);
      const rejected = createMockSession({ ...overrides, logout });
      const accepted = createMockSession();
      const login = vi
        .fn<ContestProvider["login"]>()
        .mockResolvedValueOnce(rejected)
        .mockResolvedValueOnce(accepted);
      const app = createContestApp({
        provider: createMockProvider({ login }),
        instance: TEST_INSTANCE,
        credentials,
        logger,
      });
      const initial = createMockSession();
      app.setSession(initial);
      const prompts = trackPrompts(app.reauth);
      const read = (session: ContestSession) =>
        session === initial ? Promise.reject(expired()) : Promise.resolve("ok");
      const run = app.runWithSession(TEST_CONTEST_REF, read, { retryOnSessionExpired: true });
      await prompts.opened;
      const promptId = app.reauth.getPrompt()?.id;

      await app.reauth.submit({ login: rejected.user.login, password: PASSWORD });

      expect(logout).toHaveBeenCalledExactlyOnceWith();
      expect(credentials.store).not.toHaveBeenCalled();
      expect(app.getSession(TEST_CONTEST_REF)).toBe(initial);
      expect(app.reauth.getPrompt()).toMatchObject({
        id: promptId,
        busy: false,
        sessionMismatch: true,
      });

      const sessionsAtStore: (ContestSession | undefined)[] = [];
      credentials.store.mockImplementation(() => {
        sessionsAtStore.push(app.getSession(TEST_CONTEST_REF));
        return Promise.resolve();
      });
      await app.reauth.submit({ login: TEST_USER.login, password: PASSWORD });
      await expect(run).resolves.toBe("ok");
      closing.reject(new Error(PASSWORD));
      await vi.waitFor(() => {
        expect(logger.warn).toHaveBeenCalledOnce();
      });
      expect(logger.text()).not.toContain(PASSWORD);
      expect(app.getSession(TEST_CONTEST_REF)).toBe(accepted);
      expect(sessionsAtStore).toEqual([accepted]);
      expect(credentials.store).toHaveBeenCalledExactlyOnceWith({
        login: TEST_USER.login,
        password: PASSWORD,
      });
      expect(app.reauth.getPrompt()).toBeNull();
      app.dispose();
    },
  );

  it("does not stop silent sign-in when the session was restored in the dialog", async () => {
    const credentials = createMockCredentialStore();
    const onSessionExpired = vi.fn<OnSessionExpired>(() => Promise.reject(declined(refused())));
    const app = createContestApp({
      // The same account signs in again, so the waiting request may be repeated.
      provider: createMockProvider({
        login: (ref) => Promise.resolve(createMockSession({ ref })),
      }),
      instance: TEST_INSTANCE,
      credentials,
      onSessionExpired,
    });
    const initial = createMockSession();
    app.setSession(initial);
    const prompts = trackPrompts(app.reauth);
    const read = vi.fn((session: ContestSession) =>
      session === initial ? Promise.reject(expired()) : Promise.resolve("ok"),
    );
    const run = app.runWithSession(TEST_CONTEST_REF, read, { retryOnSessionExpired: true });
    await prompts.opened;

    await app.reauth.submit({ login: TEST_USER.login, password: PASSWORD });
    await expect(run).resolves.toBe("ok");

    expect(credentials.store).toHaveBeenCalledExactlyOnceWith({
      login: TEST_USER.login,
      password: PASSWORD,
    });
    expect(credentials.preventSilentAccess).not.toHaveBeenCalled();
    app.dispose();
  });

  it("does not stop silent sign-in when the user dismissed the dialog", async () => {
    const credentials = createMockCredentialStore();
    const onSessionExpired = vi.fn<OnSessionExpired>(() => Promise.reject(declined(refused())));
    const app = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
      credentials,
      onSessionExpired,
    });
    app.setSession(createMockSession());
    const prompts = trackPrompts(app.reauth);
    const error = expired();
    const run = app.runWithSession(TEST_CONTEST_REF, () => Promise.reject(error), {
      retryOnSessionExpired: true,
    });
    await prompts.opened;

    app.reauth.cancel();
    await expect(run).rejects.toBe(error);

    expect(app.getSession(TEST_CONTEST_REF)).toBeDefined();
    expect(credentials.store).not.toHaveBeenCalled();
    expect(credentials.preventSilentAccess).not.toHaveBeenCalled();
    app.dispose();
  });

  it("lets the next silent sign-in use the password the user typed into the dialog", async () => {
    const credentials = createMockCredentialStore({
      login: TEST_USER.login,
      password: "old-secret",
    });
    const login = vi.fn<ContestProvider["login"]>((ref, creds) =>
      creds.password === PASSWORD
        ? Promise.resolve(createMockSession({ ref }))
        : Promise.reject(refused()),
    );
    // The production handler lives in the auth package; the app only knows its interface. This one
    // signs in with the password the manager holds for the expired account or reports the expiry.
    const onSessionExpired = vi.fn<OnSessionExpired>(async ({ ref, user }, signal) => {
      const stored = await credentials.get(signal);
      if (stored === null || stored.login !== user?.login) {
        throw declined(refused());
      }
      try {
        return await login(ref, stored, signal);
      } catch (error) {
        if (isProviderError(error) && error.kind === "invalidCredentials") {
          throw declined(error);
        }
        throw error;
      }
    });
    const app = createContestApp({
      provider: createMockProvider({ login }),
      instance: TEST_INSTANCE,
      credentials,
      onSessionExpired,
    });
    const initial = createMockSession();
    app.setSession(initial);
    const prompts = trackPrompts(app.reauth);

    // The stored password is refused, so the dialog opens with the hint.
    const firstRead = vi.fn((session: ContestSession) =>
      session === initial ? Promise.reject(expired()) : Promise.resolve("ok"),
    );
    const run = app.runWithSession(TEST_CONTEST_REF, firstRead, {
      retryOnSessionExpired: true,
    });
    await prompts.opened;
    expect(app.reauth.getPrompt()?.error.kind).toBe("invalidCredentials");
    await app.reauth.submit({ login: TEST_USER.login, password: PASSWORD });
    await expect(run).resolves.toBe("ok");
    expect(credentials.store).toHaveBeenCalledExactlyOnceWith({
      login: TEST_USER.login,
      password: PASSWORD,
    });

    // The next expiry is resolved silently with the password the manager kept.
    const current = app.getSession(TEST_CONTEST_REF);
    const read = vi.fn((session: ContestSession) =>
      session === current ? Promise.reject(expired()) : Promise.resolve("ok"),
    );
    await expect(
      app.runWithSession(TEST_CONTEST_REF, read, { retryOnSessionExpired: true }),
    ).resolves.toBe("ok");

    expect(read).toHaveBeenCalledTimes(2);
    expect(onSessionExpired).toHaveBeenCalledTimes(2);
    expect(login.mock.calls.map(([, creds]) => creds.password)).toEqual([
      "old-secret",
      PASSWORD,
      PASSWORD,
    ]);
    expect(prompts.shown()).toHaveLength(1);
    expect(app.reauth.getPrompt()).toBeNull();
    app.dispose();
  });
});
