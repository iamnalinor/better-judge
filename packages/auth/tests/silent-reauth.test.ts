import { describe, expect, it } from "vitest";

import { createSilentReauth, type SessionExpiry } from "@better-judge/auth";
import { type ContestSession, isProviderError, providerError } from "@better-judge/contract";

import { type CapturingLogger, createCapturingLogger } from "./support/capturing-logger.ts";
import { collectErrorText } from "./support/error-text.ts";
import {
  createStubCredentialStore,
  type StubCredentialStore,
} from "./support/stub-credential-store.ts";
import {
  ALICE,
  BOB,
  createStubProvider,
  createStubSession,
  type StubProvider,
  STUB_CONTEST,
} from "./support/stub-provider.ts";

const PASSWORD = "correct horse battery staple";
const ALICE_PASSWORD = { login: ALICE.login, password: PASSWORD };

const expiry = (): SessionExpiry => ({ ref: STUB_CONTEST, user: ALICE });

/** The only error the UI may act on after a silent sign-in was declined: an expiry it shows a dialog for. */
const isFinalExpiry = (error: unknown): boolean =>
  isProviderError(error) && error.kind === "sessionExpired" && error.retryable === false;

/** The rejection reason of the outcome, or the session when it resolved. */
const failureOf = async (outcome: Promise<ContestSession>): Promise<unknown> => {
  try {
    return await outcome;
  } catch (error) {
    return error;
  }
};

type Harness = {
  readonly logger: CapturingLogger;
  readonly onSessionExpired: ReturnType<typeof createSilentReauth>;
  readonly provider: StubProvider;
  readonly store: StubCredentialStore;
};

const createHarness = (saved: Parameters<typeof createStubCredentialStore>[0] = ALICE_PASSWORD) => {
  const logger = createCapturingLogger();
  const provider = createStubProvider();
  const store = createStubCredentialStore(saved);
  return {
    logger,
    onSessionExpired: createSilentReauth({ credentials: store, logger, provider }),
    provider,
    store,
  };
};

describe("createSilentReauth", () => {
  it("signs in once with the stored password of the same account and returns the verified session", async () => {
    const { onSessionExpired, provider, store } = createHarness();
    const fresh = createStubSession();
    provider.login.mockResolvedValue(fresh);
    const controller = new AbortController();

    expect(await onSessionExpired(expiry(), controller.signal)).toBe(fresh);
    expect(store.get).toHaveBeenCalledExactlyOnceWith(controller.signal);
    expect(provider.loginAttempts()).toEqual([
      { credentials: ALICE_PASSWORD, ref: STUB_CONTEST, signal: controller.signal },
    ]);
  });

  it("ignores a stored password that belongs to another login", async () => {
    const { onSessionExpired, provider } = createHarness({ login: BOB.login, password: PASSWORD });

    expect(isFinalExpiry(await failureOf(onSessionExpired(expiry())))).toBe(true);
    expect(provider.login).not.toHaveBeenCalled();
  });

  it("leaves the session expired where no password is stored", async () => {
    const { onSessionExpired, provider } = createHarness(null);

    expect(isFinalExpiry(await failureOf(onSessionExpired(expiry())))).toBe(true);
    expect(provider.login).not.toHaveBeenCalled();
  });

  it("turns a rejected password into the expiry the user has to resolve, after one attempt", async () => {
    const { onSessionExpired, provider } = createHarness();
    const rejected = providerError({ kind: "invalidCredentials", retryable: false }, null);
    provider.login.mockRejectedValue(rejected);

    const failure = await failureOf(onSessionExpired(expiry()));
    expect(isFinalExpiry(failure)).toBe(true);
    expect(isProviderError(failure) && failure.cause).toBe(rejected);
    expect(provider.login).toHaveBeenCalledTimes(1);
  });

  it("discards a session that came back for another account", async () => {
    const { onSessionExpired, provider } = createHarness();
    const stranger = createStubSession({ user: BOB });
    provider.login.mockResolvedValue(stranger);

    expect(isFinalExpiry(await failureOf(onSessionExpired(expiry())))).toBe(true);
    expect(stranger.logoutCalls()).toBe(1);
  });

  it("discards the session and stops when a sign-out cancels the sign-in", async () => {
    const { onSessionExpired, provider } = createHarness();
    const late = createStubSession();
    const pending = Promise.withResolvers<ContestSession>();
    provider.login.mockReturnValue(pending.promise);
    const controller = new AbortController();
    const reason = providerError({ kind: "sessionExpired", retryable: false }, null);

    const outcome = failureOf(onSessionExpired(expiry(), controller.signal));
    controller.abort(reason);
    pending.resolve(late);

    expect(await outcome).toBe(reason);
    expect(late.logoutCalls()).toBe(1);
  });

  it("keeps the password out of every log line and error on each way to be declined", async () => {
    const { logger, onSessionExpired, provider, store } = createHarness();
    const stranger = createStubSession({ user: BOB });
    provider.login
      .mockRejectedValueOnce(providerError({ kind: "invalidCredentials", retryable: false }, null))
      .mockResolvedValueOnce(stranger);
    store.get
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ login: BOB.login, password: PASSWORD });

    const failures: unknown[] = [];
    for (let attempt = 0; attempt < 4; attempt += 1) {
      failures.push(await failureOf(onSessionExpired(expiry())));
    }
    expect(failures.map(isFinalExpiry)).toEqual([true, true, true, true]);
    for (const failure of failures) {
      expect(collectErrorText(failure)).not.toContain(PASSWORD);
    }
    expect(logger.text()).not.toContain(PASSWORD);
  });
});
