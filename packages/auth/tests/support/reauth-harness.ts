import { expect } from "vitest";

import { createSilentReauth, type SessionExpiry, type SilentReauth } from "@better-judge/auth";
import {
  type ContestRef,
  type Credentials,
  isProviderError,
  type UserIdentity,
} from "@better-judge/contract";

import { type CapturingLogger, createCapturingLogger } from "./capturing-logger.ts";
import { createStubCredentialStore, type StubCredentialStore } from "./stub-credential-store.ts";
import {
  ALICE,
  createStubProvider,
  createStubSession,
  STUB_CONTEST,
  type StubProvider,
  type StubSession,
  type StubSessionOptions,
  tick,
} from "./stub-provider.ts";

export const PASSWORD = "correct horse battery staple";
export const ALICE_PASSWORD: Credentials = { login: ALICE.login, password: PASSWORD };

/** What a promise settles with: its value, or the reason it rejected with. */
export const settleOf = async (call: () => Promise<unknown>): Promise<unknown> => {
  try {
    return await call();
  } catch (error) {
    return error;
  }
};

/** The only error the UI may act on after a silent sign-in was declined: an expiry it shows a dialog for. */
export const isFinalExpiry = (error: unknown): boolean =>
  isProviderError(error) && error.kind === "sessionExpired";

export const expiryOf = ({
  user = ALICE,
  ref = STUB_CONTEST,
}: {
  readonly user?: UserIdentity;
  readonly ref?: ContestRef;
} = {}): SessionExpiry => ({
  ref,
  user,
});

export type ReauthHarness = {
  readonly logger: CapturingLogger;
  readonly onSessionExpired: SilentReauth;
  readonly provider: StubProvider;
  /** A session for a scripted provider answer. The count after each event knows about it. */
  readonly session: (options?: StubSessionOptions) => StubSession;
  readonly sessions: readonly StubSession[];
  readonly store: StubCredentialStore;
  /** Runs one expiry event and returns what the handler settled with. */
  readonly run: (event: SessionExpiry, signal?: AbortSignal) => Promise<unknown>;
};

/**
A silent sign-in over a stub provider and a stub store. Every session the handler can get comes
from `session`, so the count after an event sees what was done with it.
*/
export const createReauthHarness = (saved: Credentials | null = ALICE_PASSWORD): ReauthHarness => {
  const logger = createCapturingLogger();
  const provider = createStubProvider();
  const store = createStubCredentialStore(saved);
  const sessions: StubSession[] = [];
  const session = (options: StubSessionOptions = {}): StubSession => {
    const created = createStubSession(options);
    sessions.push(created);
    return created;
  };
  const onSessionExpired = createSilentReauth({ credentials: store, logger, provider });
  // A sign-in the test did not script is answered with a session for the contest that was asked for.
  provider.login.mockImplementation(async (ref) => {
    await tick();
    return session({ ref });
  });

  const run = async (event: SessionExpiry, signal?: AbortSignal): Promise<unknown> => {
    const loginsBefore = provider.login.mock.calls.length;
    const outcome = await settleOf(async () => await onSessionExpired(event, signal));
    // One expiry event costs at most one sign-in, and the session it produced is only inspected:
    // no request is made or repeated on the user's behalf.
    expect(provider.login.mock.calls.length - loginsBefore).toBeLessThanOrEqual(1);
    for (const created of sessions) {
      expect(created.submitCalls()).toBe(0);
      expect(created.runs).not.toHaveBeenCalled();
      expect(created.status).not.toHaveBeenCalled();
    }
    return outcome;
  };

  return { logger, onSessionExpired, provider, session, sessions, store, run };
};
