import {
  type ContestProvider,
  type ContestRef,
  type ContestSession,
  type Credentials,
  runId,
  type UserIdentity,
} from "@better-judge/contract";
import { type Mock, vi } from "vitest";

export const STUB_INSTANCE = {
  origin: "https://judge.example.test",
  entryPath: "/cgi-bin/new-client",
};

export const STUB_CONTEST: ContestRef = { instance: STUB_INSTANCE, contestId: "2401" };

export const ALICE: UserIdentity = { id: "u-alice", login: "alice", displayName: "Alice" };
export const BOB: UserIdentity = { id: "u-bob", login: "bob", displayName: "Bob" };

export type StubSession = ContestSession & {
  readonly logoutCalls: () => number;
  readonly submitCalls: () => number;
};

type StubSessionOptions = {
  readonly ref?: ContestRef;
  readonly user?: UserIdentity;
};

/** A contest session whose calls can be counted; `logout` and `submit` are the ones that matter here. */
export const createStubSession = (options: StubSessionOptions = {}): StubSession => {
  const ref = options.ref ?? STUB_CONTEST;
  const logout = vi.fn<ContestSession["logout"]>().mockResolvedValue(undefined);
  const submit = vi.fn<ContestSession["submit"]>().mockResolvedValue({ runId: runId("1") });
  return {
    ref,
    user: options.user ?? ALICE,
    protocolDepth: "verdict",
    status: vi.fn<ContestSession["status"]>().mockResolvedValue({
      ref,
      title: "Stub contest",
      problems: [],
      languages: [],
    }),
    problem: vi.fn<ContestSession["problem"]>(),
    statement: vi.fn<ContestSession["statement"]>(),
    attachment: vi.fn<ContestSession["attachment"]>(),
    submit,
    runs: vi.fn<ContestSession["runs"]>().mockResolvedValue([]),
    run: vi.fn<ContestSession["run"]>(),
    logout,
    logoutCalls: () => logout.mock.calls.length,
    submitCalls: () => submit.mock.calls.length,
  };
};

export type LoginAttempt = {
  readonly credentials: Credentials;
  readonly ref: ContestRef;
  readonly signal: AbortSignal | undefined;
};

/** A provider whose `login` is a mock: script it with `mockResolvedValue`, `mockRejectedValue` or `mockReturnValue`. */
export type StubProvider = Omit<ContestProvider, "login"> & {
  readonly login: Mock<ContestProvider["login"]>;
  /** Every login attempt with the credential it carried and the signal it was given. */
  readonly loginAttempts: () => readonly LoginAttempt[];
};

export const createStubProvider = (): StubProvider => {
  const login: Mock<ContestProvider["login"]> = vi
    .fn<ContestProvider["login"]>()
    .mockResolvedValue(createStubSession());
  return {
    kind: "stub",
    probe: vi.fn<ContestProvider["probe"]>().mockResolvedValue({ instance: STUB_INSTANCE }),
    contestInfo: vi.fn<ContestProvider["contestInfo"]>(),
    login,
    loginAttempts: () =>
      login.mock.calls.map(([ref, credentials, signal]) => ({ credentials, ref, signal })),
  };
};
