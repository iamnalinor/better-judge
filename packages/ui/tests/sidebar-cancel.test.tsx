import type { ReactNode } from "react";

import { act, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router";
import { expect, it, vi } from "vitest";

import {
  type ContestSession,
  type ProblemDetails,
  problemId,
  providerError,
  runId,
  type RunSummary,
} from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";

import { useRunsQuery } from "../src/screens/parts/session-queries.ts";
import { useSidebarResults } from "../src/screens/workspace/use-sidebar-results.ts";
import {
  createMockProvider,
  createMockRouter,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
} from "./support/mock-provider.ts";

const problems = ["B", "C"].map((shortName) => ({
  id: problemId(shortName),
  shortName,
  viewable: true,
  submittable: true,
}));

const submissions = problems.map<RunSummary>(({ id }, index) => ({
  id: runId(String(index + 1)),
  problemId: id,
  submittedAt: 1000,
  verdict: { kind: "WA" },
}));

const useSidebar = () => ({
  navigate: useNavigate(),
  sidebar: useSidebarResults({
    ref: TEST_CONTEST_REF,
    allRuns: useRunsQuery(TEST_CONTEST_REF),
    problems,
    active: undefined,
    activeProblemId: undefined,
    problemRuns: undefined,
    status: undefined,
    isWaiting: false,
  }),
});

it.each(["navigation", "user switch"])("stops the sidebar retry queue on %s", async (change) => {
  const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
  const session = createMockSession();
  const pending = Promise.withResolvers<ProblemDetails>();
  const error = providerError({ kind: "protocol", retryable: false }, null, { httpStatus: 400 });
  const read = vi
    .fn<ContestSession["problem"]>()
    .mockRejectedValueOnce(error)
    .mockRejectedValueOnce(error)
    .mockReturnValueOnce(pending.promise)
    .mockRejectedValue(error);
  app.setSession({
    ...session,
    hasDeferredDiscovery: true as const,
    runs: () => Promise.resolve(submissions),
    problem: read,
  });
  const router = createMockRouter();
  const view = renderHook(useSidebar, {
    wrapper: ({ children }: { readonly children: ReactNode }) => (
      <ContestAppProvider app={app} router={router}>
        <MemoryRouter initialEntries={["/problem/A"]}>
          <Routes>
            <Route element={children} path="/problem/A" />
            <Route element={<p>Посылки</p>} path="/runs" />
          </Routes>
        </MemoryRouter>
      </ContestAppProvider>
    ),
  });
  try {
    await waitFor(() => {
      expect(view.result.current.sidebar.unavailable.size).toBe(2);
    });
    const retry = view.result.current.sidebar.failure?.retry();
    const reads = () => read.mock.calls.map(([id]) => id);
    expect(reads()).toEqual(["B", "C", "B"]);
    if (change === "navigation") {
      await act(async () => {
        await view.result.current.navigate("/runs");
      });
      await screen.findByText("Посылки");
    } else {
      act(() => {
        app.setSession({ ...session, user: { ...session.user, id: "another" }, problem: read });
      });
    }
    await act(async () => {
      pending.resolve({
        ...(await session.problem(problemId("B"))),
        id: problemId("B"),
        shortName: "B",
      });
      await retry;
    });
    expect(reads()).toEqual(["B", "C", "B"]);
  } finally {
    view.unmount();
    app.dispose();
  }
});
