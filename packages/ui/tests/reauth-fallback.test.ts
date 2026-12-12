import { describe, expect, it, vi } from "vitest";

import { type ContestProvider, type ContestSession, providerError } from "@better-judge/contract";
import { createContestApp, createReauthCoordinator, type OnSessionExpired } from "@better-judge/ui";

import {
  createMockProvider,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
  TEST_USER,
} from "./support/mock-provider.ts";
import { declined, expired, refused, trackPrompts } from "./support/reauth-testing.ts";

const TYPED_AGAIN = "typed-later";

describe("createReauthCoordinator with a silent handler", () => {
  it("asks the silent handler first and opens the dialog once when it reports the session still expired", async () => {
    const onSessionExpired = vi.fn<OnSessionExpired>(() => Promise.reject(declined(refused())));
    const login = vi.fn<ContestProvider["login"]>();
    const coordinator = createReauthCoordinator({
      provider: createMockProvider({ login }),
      onSessionExpired,
    });
    const prompts = trackPrompts(coordinator);
    const context = { ref: TEST_CONTEST_REF, user: TEST_USER, error: expired() };

    const pending = Promise.allSettled([
      coordinator.request(context),
      coordinator.request(context),
      coordinator.request(context),
    ]);
    await prompts.opened;

    expect(onSessionExpired).toHaveBeenCalledTimes(1);
    expect(prompts.shown()).toHaveLength(1);
    // What the handler learned is shown; the account stays for the prefilled login.
    expect(coordinator.getPrompt()).toMatchObject({
      ref: TEST_CONTEST_REF,
      user: TEST_USER,
      busy: false,
      error: { kind: "invalidCredentials" },
    });
    expect(login).not.toHaveBeenCalled();

    // Dismissing the dialog returns the expiry the request failed with, not the silent failure.
    coordinator.cancel();
    expect(await pending).toEqual([
      { status: "rejected", reason: context.error },
      { status: "rejected", reason: context.error },
      { status: "rejected", reason: context.error },
    ]);
    coordinator.dispose();
  });

  it.each(["offline", "timeout", "rateLimited"] as const)(
    "does not open the dialog when the silent handler fails with %s",
    async (kind) => {
      const failure = providerError({ kind, retryable: true }, null);
      const onSessionExpired = vi.fn<OnSessionExpired>(() => Promise.reject(failure));
      const login = vi.fn<ContestProvider["login"]>();
      const coordinator = createReauthCoordinator({
        provider: createMockProvider({ login }),
        onSessionExpired,
      });
      const context = { ref: TEST_CONTEST_REF, user: TEST_USER, error: expired() };

      const settled = await Promise.allSettled([
        coordinator.request(context),
        coordinator.request(context),
      ]);

      expect(settled).toEqual([
        { status: "rejected", reason: failure },
        { status: "rejected", reason: failure },
      ]);
      expect(onSessionExpired).toHaveBeenCalledTimes(1);
      expect(coordinator.getPrompt()).toBeNull();
      expect(login).not.toHaveBeenCalled();
      coordinator.dispose();
    },
  );

  it("does not open the dialog for a request cancelled while the silent handler was running", async () => {
    const answering = Promise.withResolvers<ContestSession>();
    const onSessionExpired = vi.fn<OnSessionExpired>(() => answering.promise);
    const login = vi.fn<ContestProvider["login"]>();
    const coordinator = createReauthCoordinator({
      provider: createMockProvider({ login }),
      onSessionExpired,
    });
    const controller = new AbortController();

    const pending = coordinator.request(
      { ref: TEST_CONTEST_REF, user: TEST_USER, error: expired() },
      controller.signal,
    );
    controller.abort();
    answering.reject(declined(refused()));
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });

    expect(coordinator.getPrompt()).toBeNull();
    expect(login).not.toHaveBeenCalled();
    coordinator.dispose();
  });
});

describe("createContestApp with a silent handler", () => {
  it("repeats a read once after the session was restored and stops when it expires again", async () => {
    const fresh = createMockSession();
    const onSessionExpired = vi.fn<OnSessionExpired>(() => Promise.resolve(fresh));
    const app = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
      onSessionExpired,
    });
    app.setSession(createMockSession());
    const error = expired();
    const read = vi.fn(() => Promise.reject(error));

    await expect(
      app.runWithSession(TEST_CONTEST_REF, read, { retryOnSessionExpired: true }),
    ).rejects.toBe(error);

    expect(read).toHaveBeenCalledTimes(2);
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
    expect(app.getSession(TEST_CONTEST_REF)).toBe(fresh);
    app.dispose();
  });

  it("closes the dialog that followed a declined silent sign-in on logout and does not adopt the late session", async () => {
    const answering = Promise.withResolvers<ContestSession>();
    const login = vi.fn<ContestProvider["login"]>(() => answering.promise);
    const onSessionExpired = vi.fn<OnSessionExpired>(() => Promise.reject(declined(refused())));
    const app = createContestApp({
      provider: createMockProvider({ login }),
      instance: TEST_INSTANCE,
      onSessionExpired,
    });
    app.setSession(createMockSession());
    const prompts = trackPrompts(app.reauth);
    const error = expired();

    const run = app.runWithSession(TEST_CONTEST_REF, () => Promise.reject(error), {
      retryOnSessionExpired: true,
    });
    await prompts.opened;
    const submitting = app.reauth.submit({ login: TEST_USER.login, password: TYPED_AGAIN });

    await app.logout(TEST_CONTEST_REF);

    expect(app.reauth.getPrompt()).toBeNull();
    await expect(run).rejects.toBe(error);
    answering.resolve(createMockSession());
    await submitting;
    await Promise.resolve();

    expect(app.getSession(TEST_CONTEST_REF)).toBeUndefined();
    expect(login).toHaveBeenCalledTimes(1);
    app.dispose();
  });

  it("cancels a silent sign-in that is in flight on logout and does not adopt its session", async () => {
    const answering = Promise.withResolvers<ContestSession>();
    const called = Promise.withResolvers<undefined>();
    const signals: (AbortSignal | undefined)[] = [];
    const onSessionExpired = vi.fn<OnSessionExpired>((_context, signal) => {
      signals.push(signal);
      called.resolve(undefined);
      return answering.promise;
    });
    const app = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
      onSessionExpired,
    });
    app.setSession(createMockSession());
    const error = expired();

    const run = app.runWithSession(TEST_CONTEST_REF, () => Promise.reject(error), {
      retryOnSessionExpired: true,
    });
    await called.promise;
    await app.logout(TEST_CONTEST_REF);

    expect(signals[0]?.aborted).toBe(true);
    expect(app.reauth.getPrompt()).toBeNull();
    await expect(run).rejects.toBe(error);
    answering.resolve(createMockSession());
    await Promise.resolve();

    expect(app.getSession(TEST_CONTEST_REF)).toBeUndefined();
    app.dispose();
  });
});
