import { afterEach, describe, expect, it, vi } from "vitest";

import { passwordCredentialStore, type SessionExpiry } from "@better-judge/auth";
import {
  type ContestSession,
  type Credentials,
  type CredentialStore,
  providerError,
} from "@better-judge/contract";

import { createCapturingLogger } from "./support/capturing-logger.ts";
import { collectErrorText } from "./support/error-text.ts";
import { installPasswordManager } from "./support/fake-password-manager.ts";
import {
  ALICE_PASSWORD,
  createReauthHarness,
  expiryOf,
  PASSWORD,
  type ReauthHarness,
  settleOf,
} from "./support/reauth-harness.ts";
import { BOB, STUB_CONTEST, tick } from "./support/stub-provider.ts";

/** Everything a path produced that a password could surface in. */
type Trace = {
  /** What the path settled with. A value is inspected like a rejection, so nothing is skipped. */
  readonly outcomes: readonly unknown[];
  readonly logs: string;
};

type StoreCall = readonly [name: string, call: (store: CredentialStore) => Promise<unknown>];

const REFUSALS = ["NotAllowedError", "SecurityError", "InvalidStateError"] as const;

const STORE_CALLS: readonly StoreCall[] = [
  ["get", async (store) => await store.get()],
  [
    "store",
    async (store) => {
      await store.store(ALICE_PASSWORD);
    },
  ],
  [
    "preventSilentAccess",
    async (store) => {
      await store.preventSilentAccess();
    },
  ],
];

/** Where in the trace the password surfaced: the log, then once per value that carries it. */
const leaksIn = (trace: Trace): string[] => [
  ...(trace.logs.includes(PASSWORD) ? ["log"] : []),
  ...trace.outcomes
    .filter((outcome) => collectErrorText(outcome).includes(PASSWORD))
    .map(() => "a settled value"),
];

/** An error of another layer that carries the password in its message and in a field. */
const leaking = (what: string): Error =>
  Object.assign(new Error(`${what} failed for ${PASSWORD}`), { password: PASSWORD });

/** A password manager refusal of the given class whose message carries the password. */
const refusal = (errorName: string): Error =>
  Object.assign(new DOMException(`request failed for ${PASSWORD}`, errorName), {
    password: PASSWORD,
  });

/** The log is read once the event is over, so it holds every line the event wrote. */
const traceOf = async (
  harness: ReauthHarness,
  attempt: { readonly event?: SessionExpiry; readonly signal?: AbortSignal } = {},
): Promise<Trace> => {
  const outcome = await harness.run(attempt.event ?? expiryOf(), attempt.signal);
  return { logs: harness.logger.text(), outcomes: [outcome] };
};

const cancelBeforeStart = async (): Promise<Trace> => {
  const controller = new AbortController();
  controller.abort(providerError({ kind: "sessionExpired", retryable: false }, null));
  return await traceOf(createReauthHarness(), { signal: controller.signal });
};

/** Cancels the sign-in while the given step is in flight; the step finishes after the cancellation. */
const cancelDuring = async (step: "the password read" | "the sign-in"): Promise<Trace> => {
  const harness = createReauthHarness();
  const controller = new AbortController();
  const reason = providerError({ kind: "sessionExpired", retryable: false }, null);
  const reached = Promise.withResolvers<undefined>();
  const password = Promise.withResolvers<Credentials | null>();
  const session = Promise.withResolvers<ContestSession>();
  if (step === "the password read") {
    harness.store.get.mockImplementation(async () => {
      reached.resolve(undefined);
      return await password.promise;
    });
  } else {
    harness.provider.login.mockImplementation(async () => {
      reached.resolve(undefined);
      return await session.promise;
    });
  }
  const trace = traceOf(harness, { signal: controller.signal });
  await reached.promise;
  controller.abort(reason);
  password.resolve(ALICE_PASSWORD);
  session.resolve(harness.session());
  return await trace;
};

const REAUTH_PATHS: readonly (readonly [string, () => Promise<Trace>])[] = [
  ["a successful sign-in", async () => await traceOf(createReauthHarness())],
  ["no stored password", async () => await traceOf(createReauthHarness(null))],
  [
    "a stored password of another account",
    async () => await traceOf(createReauthHarness({ login: BOB.login, password: PASSWORD })),
  ],
  [
    "an anonymous request",
    async () => await traceOf(createReauthHarness(), { event: { ref: STUB_CONTEST } }),
  ],
  [
    "a session of another account that is discarded",
    async () => {
      const harness = createReauthHarness();
      harness.provider.login.mockResolvedValue(harness.session({ user: BOB }));
      return await traceOf(harness);
    },
  ],
  [
    "a discard whose logout fails with the password in its error",
    async () => {
      const harness = createReauthHarness();
      const stranger = harness.session({ user: BOB });
      stranger.logout.mockRejectedValue(
        providerError({ kind: "offline", retryable: true }, leaking("logout"), {
          reason: PASSWORD,
        }),
      );
      harness.provider.login.mockResolvedValue(stranger);
      return await traceOf(harness);
    },
  ],
  [
    "a second sign-in inside the cooldown",
    async () => {
      vi.spyOn(Date, "now").mockReturnValue(0);
      const harness = createReauthHarness();
      await harness.run(expiryOf());
      return await traceOf(harness);
    },
  ],
  ["a cancellation before the start", cancelBeforeStart],
  ["a cancellation during the password read", async () => await cancelDuring("the password read")],
  ["a cancellation during the sign-in", async () => await cancelDuring("the sign-in")],
];

describe("the password never reaches a log line or an error", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("and the check itself notices the password in a log line, a message, a field and a cause chain", () => {
    const trace: Trace = {
      logs: JSON.stringify({ detail: PASSWORD }),
      outcomes: [new Error("outer", { cause: leaking("request") })],
    };

    expect(leaksIn(trace)).toEqual(["log", "a settled value"]);
  });

  it("detects a string in a non-enumerable Error.cause", () => {
    expect(collectErrorText(new Error("outer", { cause: PASSWORD }))).toContain(PASSWORD);
  });

  it.each(["invalidCredentials", "offline"] as const)(
    "drops the upstream diagnostics from a %s sign-in failure",
    async (kind) => {
      const harness = createReauthHarness();
      const failure = providerError(
        { kind, retryable: false },
        new Error("transport", {
          cause: PASSWORD,
        }),
        { reason: PASSWORD, notice: { key: "allowHost", host: PASSWORD } },
      );
      harness.provider.login.mockRejectedValue(failure);

      expect(leaksIn(await traceOf(harness))).toEqual([]);
    },
  );

  describe("when the silent sign-in ends with", () => {
    it.each(REAUTH_PATHS)("%s", async (_, path) => {
      expect(leaksIn(await path())).toEqual([]);
    });
  });

  describe("when the password manager", () => {
    it("accepts an offered password", async () => {
      const logger = createCapturingLogger();
      installPasswordManager({ saved: ALICE_PASSWORD });

      await passwordCredentialStore({ logger }).store(ALICE_PASSWORD);

      expect(leaksIn({ logs: logger.text(), outcomes: [] })).toEqual([]);
    });

    it("returns a stored password to the caller and nothing to the log", async () => {
      const logger = createCapturingLogger();
      installPasswordManager({ saved: ALICE_PASSWORD });

      expect(await passwordCredentialStore({ logger }).get()).toEqual(ALICE_PASSWORD);
      expect(leaksIn({ logs: logger.text(), outcomes: [] })).toEqual([]);
    });

    describe.each(REFUSALS)("refuses with %s", (errorName) => {
      it.each(STORE_CALLS)("to $0", async (_name, call) => {
        const logger = createCapturingLogger();
        const refuse = async (): Promise<never> => {
          await tick();
          throw refusal(errorName);
        };
        installPasswordManager({ get: refuse, preventSilentAccess: refuse, store: refuse });

        const outcome = await settleOf(async () => await call(passwordCredentialStore({ logger })));

        expect(leaksIn({ logs: logger.text(), outcomes: [outcome] })).toEqual([]);
        expect(logger.text()).toContain(errorName);
      });
    });

    it("is cancelled during a read", async () => {
      const logger = createCapturingLogger();
      const controller = new AbortController();
      const reason = providerError({ kind: "sessionExpired", retryable: false }, null);
      installPasswordManager({
        get: async (): Promise<never> => {
          controller.abort(reason);
          await tick();
          throw leaking("abort");
        },
      });

      const outcome = await settleOf(
        async () => await passwordCredentialStore({ logger }).get(controller.signal),
      );

      expect(outcome).toBe(reason);
      expect(leaksIn({ logs: logger.text(), outcomes: [outcome] })).toEqual([]);
    });
  });
});
