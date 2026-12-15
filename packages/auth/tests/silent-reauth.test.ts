import { afterEach, describe, expect, it, vi } from "vitest";

import {
  type ContestRef,
  type ContestSession,
  type Credentials,
  isProviderError,
  providerError,
} from "@better-judge/contract";

import {
  ALICE_PASSWORD,
  createReauthHarness,
  expiryOf,
  isFinalExpiry,
  type ReauthHarness,
} from "./support/reauth-harness.ts";
import {
  ALICE,
  BOB,
  STUB_CONTEST,
  STUB_INSTANCE,
  type StubSession,
} from "./support/stub-provider.ts";

const BOB_PASSWORD: Credentials = { login: BOB.login, password: "bob's own password" };
const OTHER_CONTEST: ContestRef = { instance: STUB_INSTANCE, contestId: "2402" };
const COOLDOWN_MS = 60_000;
const NOON = 1_767_656_400_000;

/** A first successful sign-in, which starts the cooldown for the account and the contest. */
const signInOnce = async (harness: ReauthHarness): Promise<void> => {
  const outcome = await harness.run(expiryOf());
  expect(outcome).toMatchObject({ ref: STUB_CONTEST, user: ALICE });
  expect(harness.provider.login).toHaveBeenCalledTimes(1);
};

describe("createSilentReauth", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("signs in once with the stored password of the same account and returns the verified session", async () => {
    const harness = createReauthHarness();
    const fresh = harness.session();
    harness.provider.login.mockResolvedValue(fresh);
    const controller = new AbortController();

    const outcome = await harness.run(expiryOf(), controller.signal);

    expect(outcome).toBe(fresh);
    expect(harness.store.get).toHaveBeenCalledExactlyOnceWith(controller.signal);
    expect(harness.provider.loginAttempts()).toEqual([
      { credentials: ALICE_PASSWORD, ref: STUB_CONTEST, signal: controller.signal },
    ]);
  });

  it("ignores a stored password that belongs to another login", async () => {
    const harness = createReauthHarness({ login: BOB.login, password: ALICE_PASSWORD.password });

    const outcome = await harness.run(expiryOf());

    expect(isFinalExpiry(outcome)).toBe(true);
    expect(harness.provider.login).not.toHaveBeenCalled();
  });

  it("leaves the session expired where no password is stored", async () => {
    const harness = createReauthHarness(null);

    const outcome = await harness.run(expiryOf());

    expect(isFinalExpiry(outcome)).toBe(true);
    expect(harness.provider.login).not.toHaveBeenCalled();
  });

  it("leaves an anonymous request expired without asking the store or the provider", async () => {
    const harness = createReauthHarness();

    const outcome = await harness.run({ ref: STUB_CONTEST });

    expect(isFinalExpiry(outcome)).toBe(true);
    expect(harness.store.get).not.toHaveBeenCalled();
    expect(harness.provider.login).not.toHaveBeenCalled();
  });

  it("turns a rejected password into the expiry the user has to resolve, after one attempt", async () => {
    const harness = createReauthHarness();
    const rejected = providerError({ kind: "invalidCredentials", retryable: false }, null);
    harness.provider.login.mockRejectedValue(rejected);

    const failure = await harness.run(expiryOf());

    expect(isFinalExpiry(failure)).toBe(true);
    expect(isProviderError(failure) && failure.cause).toMatchObject({
      kind: "invalidCredentials",
      retryable: false,
      cause: undefined,
    });
    expect(harness.provider.login).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["offline", "curl_60"],
    ["timeout", "4000 ms"],
    ["protocol", "HTTP 503"],
  ] as const)(
    "keeps the %s diagnostic without the original failure cause",
    async (kind, reason) => {
      const harness = createReauthHarness();
      const failure = providerError({ kind, retryable: true }, "raw upstream reply", { reason });
      harness.provider.login.mockRejectedValue(failure);

      expect(await harness.run(expiryOf())).toMatchObject({
        kind,
        retryable: true,
        message: `${kind} (${reason})`,
        cause: undefined,
      });
      expect(harness.provider.login).toHaveBeenCalledTimes(1);
    },
  );

  it("discards a session that came back for another account", async () => {
    const harness = createReauthHarness();
    const stranger = harness.session({ user: BOB });
    harness.provider.login.mockResolvedValue(stranger);

    const outcome = await harness.run(expiryOf());

    expect(isFinalExpiry(outcome)).toBe(true);
    expect(stranger.logoutCalls()).toBe(1);
  });

  it("discards a session that came back for another contest", async () => {
    const harness = createReauthHarness();
    const elsewhere = harness.session({ ref: OTHER_CONTEST });
    harness.provider.login.mockResolvedValue(elsewhere);

    const outcome = await harness.run(expiryOf());

    expect(isFinalExpiry(outcome)).toBe(true);
    expect(elsewhere.logoutCalls()).toBe(1);
  });

  it("stops before reading the password when the request is already cancelled", async () => {
    const harness = createReauthHarness();
    const controller = new AbortController();
    const reason = providerError({ kind: "sessionExpired", retryable: false }, null);
    controller.abort(reason);

    expect(await harness.run(expiryOf(), controller.signal)).toBe(reason);
    expect(harness.store.get).not.toHaveBeenCalled();
    expect(harness.provider.login).not.toHaveBeenCalled();
  });

  it("stops without signing in when a cancellation arrives while the password is being read", async () => {
    const harness = createReauthHarness();
    const reading = Promise.withResolvers<undefined>();
    const password = Promise.withResolvers<Credentials | null>();
    harness.store.get.mockImplementation(async () => {
      reading.resolve(undefined);
      return await password.promise;
    });
    const controller = new AbortController();
    const reason = providerError({ kind: "sessionExpired", retryable: false }, null);

    const outcome = harness.run(expiryOf(), controller.signal);
    await reading.promise;
    controller.abort(reason);
    password.resolve(ALICE_PASSWORD);

    expect(await outcome).toBe(reason);
    expect(harness.provider.login).not.toHaveBeenCalled();
  });

  it("discards the session that arrives after a cancellation and reports the cancellation", async () => {
    const harness = createReauthHarness();
    const signingIn = Promise.withResolvers<undefined>();
    const answer = Promise.withResolvers<ContestSession>();
    const late: StubSession = harness.session();
    harness.provider.login.mockImplementation(async () => {
      signingIn.resolve(undefined);
      return await answer.promise;
    });
    const controller = new AbortController();
    const reason = providerError({ kind: "sessionExpired", retryable: false }, null);

    const outcome = harness.run(expiryOf(), controller.signal);
    await signingIn.promise;
    controller.abort(reason);
    answer.resolve(late);

    expect(await outcome).toBe(reason);
    expect(late.logoutCalls()).toBe(1);
  });

  it("declines a second sign-in for the same account and contest inside the cooldown", async () => {
    vi.spyOn(Date, "now").mockReturnValue(NOON);
    const harness = createReauthHarness();
    await signInOnce(harness);

    const outcome = await harness.run(expiryOf());

    expect(isFinalExpiry(outcome)).toBe(true);
    expect(harness.provider.login).toHaveBeenCalledTimes(1);
  });

  it("does not resend a rejected stored password during the cooldown", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(NOON);
    const harness = createReauthHarness();
    harness.provider.login.mockRejectedValueOnce(
      providerError({ kind: "invalidCredentials", retryable: false }, null),
    );

    const first = await harness.run(expiryOf());
    const next = await harness.run(expiryOf());
    expect(isFinalExpiry(first)).toBe(true);
    expect(isFinalExpiry(next)).toBe(true);
    expect(harness.provider.login).toHaveBeenCalledTimes(1);

    now.mockReturnValue(NOON + COOLDOWN_MS);
    expect(await harness.run(expiryOf())).toMatchObject({ user: ALICE });
    expect(harness.provider.login).toHaveBeenCalledTimes(2);
  });

  it("still signs in for another contest and for another account inside the cooldown", async () => {
    vi.spyOn(Date, "now").mockReturnValue(NOON);
    const harness = createReauthHarness();
    await signInOnce(harness);

    const otherContest = await harness.run(expiryOf({ ref: OTHER_CONTEST }));
    harness.store.get.mockResolvedValue(BOB_PASSWORD);
    harness.provider.login.mockResolvedValue(harness.session({ ref: OTHER_CONTEST, user: BOB }));
    const otherAccount = await harness.run(expiryOf({ user: BOB, ref: OTHER_CONTEST }));

    expect(otherContest).toMatchObject({ ref: OTHER_CONTEST, user: ALICE });
    expect(otherAccount).toMatchObject({ ref: OTHER_CONTEST, user: BOB });
    expect(harness.provider.loginAttempts()).toEqual([
      { credentials: ALICE_PASSWORD, ref: STUB_CONTEST, signal: undefined },
      { credentials: ALICE_PASSWORD, ref: OTHER_CONTEST, signal: undefined },
      { credentials: BOB_PASSWORD, ref: OTHER_CONTEST, signal: undefined },
    ]);
  });

  it("allows the same account and contest to sign in again once the cooldown is over", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(NOON);
    const harness = createReauthHarness();
    await signInOnce(harness);

    now.mockReturnValue(NOON + COOLDOWN_MS - 1);
    const early = await harness.run(expiryOf());
    expect(isFinalExpiry(early)).toBe(true);

    now.mockReturnValue(NOON + COOLDOWN_MS);
    const outcome = await harness.run(expiryOf());

    expect(outcome).toMatchObject({ ref: STUB_CONTEST, user: ALICE });
    expect(harness.provider.login).toHaveBeenCalledTimes(2);
  });

  it("logs a failed discard by error class only and still reports the expiry", async () => {
    const harness = createReauthHarness();
    const stranger = harness.session({ user: BOB });
    stranger.logout.mockRejectedValue(new Error("judge unreachable"));
    harness.provider.login.mockResolvedValue(stranger);

    const outcome = await harness.run(expiryOf());

    expect(isFinalExpiry(outcome)).toBe(true);
    expect(harness.logger.text()).toContain('"error":"Error"');
    expect(harness.logger.text()).not.toContain("judge unreachable");
  });
});
