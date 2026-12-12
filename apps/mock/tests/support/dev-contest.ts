import {
  type ContestProvider,
  type ContestSession,
  languageId,
  problemId,
  runId,
} from "@better-judge/contract";

const INSTANCE = { origin: "http://127.0.0.1:8081", entryPath: "/cgi-bin/new-client" } as const;
export const TEST_REF = { instance: INSTANCE, contestId: "1" } as const;

export const createStubProvider = (): ContestProvider => ({
  kind: "ejudge",
  probe: () => Promise.resolve({ instance: INSTANCE, title: "Stub" }),
  contestInfo: (ref) =>
    Promise.resolve({
      ref,
      title: `Contest ${ref.contestId}`,
    }),
  login: () => Promise.reject(new Error("unused")),
});

export const createStubSession = (): ContestSession => ({
  ref: TEST_REF,
  user: { id: "u1", login: "alice", displayName: "Alice" },
  protocolDepth: "testData",
  status: () =>
    Promise.resolve({
      ref: TEST_REF,
      title: "Contest 1",
      phase: "running",
      problems: [{ id: problemId("1"), shortName: "A", name: "Sum" }],
      languages: [{ id: languageId("1"), shortName: "gcc", name: "GCC", family: "c" }],
    }),
  problem: (id) =>
    Promise.resolve({
      id,
      shortName: "A",
      name: "Sum",
      limits: {},
      languages: [languageId("1")],
      viewable: true,
      submittable: true,
      samples: [{ input: "1 2\n", expected: "3\n" }],
    }),
  statement: () => Promise.resolve({ format: "text", body: "Hi" }),
  attachment: () => Promise.reject(new Error("unused")),
  submit: () => Promise.resolve({ runId: runId("1") }),
  runs: () =>
    Promise.resolve([
      {
        id: runId("1"),
        problemId: problemId("1"),
        submittedAt: 1000,
        verdict: { kind: "OK" },
      },
    ]),
  run: (id) =>
    Promise.resolve({
      id,
      problemId: problemId("1"),
      submittedAt: 1000,
      verdict: { kind: "OK" },
      protocolDepth: "testData",
      tests: [{ number: 1, verdict: { kind: "OK" } }],
    }),
  logout: () => Promise.resolve(),
});
