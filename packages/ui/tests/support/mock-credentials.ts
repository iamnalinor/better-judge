import { type Mock, vi } from "vitest";

import type { Credentials, CredentialStore, Logger } from "@better-judge/contract";

/** A password manager stand-in with scripted calls. Like a real one, it serves what it was last asked to store. */
export type MockCredentialStore = CredentialStore & {
  readonly get: Mock<CredentialStore["get"]>;
  readonly store: Mock<CredentialStore["store"]>;
  readonly preventSilentAccess: Mock<CredentialStore["preventSilentAccess"]>;
};

export const createMockCredentialStore = (
  saved: Credentials | null = null,
): MockCredentialStore => {
  let stored = saved;
  return {
    get: vi.fn<CredentialStore["get"]>(() => Promise.resolve(stored)),
    store: vi.fn<CredentialStore["store"]>((credentials) => {
      stored = credentials;
      return Promise.resolve();
    }),
    preventSilentAccess: vi.fn<CredentialStore["preventSilentAccess"]>(() => Promise.resolve()),
  };
};

export type MockLogger = Logger & {
  readonly debug: Mock<Logger["debug"]>;
  readonly error: Mock<Logger["error"]>;
  /** Everything logged so far as JSON, so a test can search it for a secret. */
  readonly text: () => string;
  readonly warn: Mock<Logger["warn"]>;
};

const linesOf = (entry: Mock<Logger["debug"]>): string[] =>
  entry.mock.calls.map(([message, fields]) => JSON.stringify({ fields, message }));

export const createMockLogger = (): MockLogger => {
  const debug = vi.fn<Logger["debug"]>();
  const error = vi.fn<Logger["error"]>();
  const warn = vi.fn<Logger["warn"]>();
  return {
    debug,
    error,
    text: () => [debug, warn, error].flatMap((entry) => linesOf(entry)).join("\n"),
    warn,
  };
};
