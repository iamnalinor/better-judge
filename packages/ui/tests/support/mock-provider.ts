import { createElement, type JSX } from "react";

import {
  type ContestProvider,
  type ContestRef,
  type ContestSession,
  type ContestStatus,
  type ContestSummary,
  type InstanceRef,
  languageId,
  problemId,
  providerError,
  runId,
  type UserIdentity,
} from "@better-judge/contract";
import {
  normalizeBasePath,
  type RouterAdapter,
  type RouterLinkProps,
  type RouterLocation,
} from "@better-judge/ui";

export const TEST_INSTANCE: InstanceRef = {
  origin: "https://judge.example.test",
  entryPath: "/cgi-bin/new-client",
};

export const TEST_CONTEST_REF: ContestRef = {
  instance: TEST_INSTANCE,
  contestId: "2401",
};

export const TEST_USER: UserIdentity = {
  id: "u-student1",
  login: "student1",
  displayName: "Иван Иванов",
};

const emptyStatus = (ref: ContestRef): ContestStatus => ({
  ref,
  title: "Тестовый контест",
  phase: "running",
  problems: [],
  languages: [{ id: languageId("1"), shortName: "gcc", name: "GNU C" }],
});

export type MockSessionOptions = {
  readonly ref?: ContestRef;
  readonly user?: UserIdentity;
  readonly withStandings?: boolean;
  readonly status?: ContestSession["status"];
  readonly logout?: ContestSession["logout"];
};

export const createMockSession = (options: MockSessionOptions = {}): ContestSession => {
  const ref = options.ref ?? TEST_CONTEST_REF;
  const user = options.user ?? TEST_USER;
  return {
    ref,
    user,
    protocolDepth: "tests",
    status: options.status ?? (() => Promise.resolve(emptyStatus(ref))),
    problem: () =>
      Promise.resolve({
        id: problemId("1"),
        shortName: "A",
        title: "A+B",
        viewable: true,
        submittable: true,
        limits: { timeMs: 1000, memoryBytes: 64 * 1024 * 1024 },
        languages: [],
      }),
    statement: () => Promise.resolve({ format: "text", body: "a + b" }),
    attachment: () => Promise.resolve(new Blob()),
    submit: () => Promise.resolve({ runId: runId("1"), submittedAt: Date.now() }),
    runs: () => Promise.resolve([]),
    run: () =>
      Promise.resolve({
        id: runId("1"),
        problemId: problemId("1"),
        submittedAt: Date.now(),
        verdict: { kind: "OK" },
        protocolDepth: "tests",
        tests: [],
      }),
    logout: options.logout ?? (() => Promise.resolve()),
    ...(options.withStandings === true && {
      standings: {
        load: () => Promise.resolve({ frozen: false, virtual: false, problems: [], rows: [] }),
      },
    }),
  };
};

export type MockProviderOverrides = Partial<ContestProvider>;

export const createMockProvider = (overrides: MockProviderOverrides = {}): ContestProvider => ({
  kind: "mock",
  probe: overrides.probe ?? ((instance) => Promise.resolve({ instance, title: "Mock Judge" })),
  contestInfo:
    overrides.contestInfo ??
    ((ref): Promise<ContestSummary> => Promise.resolve({ ref, title: `Contest ${ref.contestId}` })),
  login:
    overrides.login ??
    ((ref, creds) => {
      if (creds.password === "bad") {
        return Promise.reject(
          providerError({ kind: "invalidCredentials", retryable: false }, null),
        );
      }
      return Promise.resolve(
        createMockSession({
          ref,
          user: { id: `u-${creds.login}`, login: creds.login, displayName: creds.login },
        }),
      );
    }),
  ...(overrides.catalog !== undefined && { catalog: overrides.catalog }),
});

const MockLink = ({ children, className, to, ...rest }: RouterLinkProps): JSX.Element =>
  createElement("a", { className, href: to, ...rest }, children);

const noopNavigate = (): void => undefined;
const mockNavigateHook = (): (() => void) => noopNavigate;

export const createMockRouter = (basePath = ""): RouterAdapter => {
  const normalized = normalizeBasePath(basePath);
  const location: RouterLocation = {
    pathname: normalized.length > 0 ? normalized : "/",
    search: "",
    hash: "",
  };
  const mockLocationHook = (): RouterLocation => location;
  return {
    Link: MockLink,
    useNavigate: mockNavigateHook,
    useLocation: mockLocationHook,
    basePath: normalized,
  };
};
