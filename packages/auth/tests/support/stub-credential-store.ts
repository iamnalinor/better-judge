import type { CredentialStore, Credentials } from "@better-judge/contract";
import { type Mock, vi } from "vitest";

/** A credential store with scripted answers; by default it holds the given pair or nothing. */
export type StubCredentialStore = {
  readonly get: Mock<CredentialStore["get"]>;
  readonly store: Mock<CredentialStore["store"]>;
  readonly preventSilentAccess: Mock<CredentialStore["preventSilentAccess"]>;
};

export const createStubCredentialStore = (
  saved: Credentials | null = null,
): StubCredentialStore => ({
  get: vi.fn<CredentialStore["get"]>().mockResolvedValue(saved),
  store: vi.fn<CredentialStore["store"]>().mockResolvedValue(undefined),
  preventSilentAccess: vi.fn<CredentialStore["preventSilentAccess"]>().mockResolvedValue(undefined),
});
