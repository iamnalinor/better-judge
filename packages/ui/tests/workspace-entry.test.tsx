import type { JSX } from "react";

import { render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { expect, it, vi } from "vitest";

import {
  type ContestSession,
  type ProblemDetails,
  problemId,
  type RunSummary,
  type Statement,
} from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";
import { reactRouterAdapter } from "@better-judge/ui/react-router";
import { ProblemWorkspace } from "@better-judge/ui/screens";

import {
  createMockProvider,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
} from "./support/mock-provider.ts";

const adapter = reactRouterAdapter("/ejudge");

const Shell = (): JSX.Element => {
  const location = adapter.useLocation();
  return (
    <>
      <output data-testid="location">{location.pathname}</output>
      <Outlet />
    </>
  );
};

const problem: ProblemDetails = {
  id: problemId("1"),
  shortName: "A",
  title: "A+B",
  viewable: true,
  submittable: true,
  limits: {},
  languages: [],
};

// Hosts often declare the contest and the problem routes with separate components,
// so the entry's redirect mounts a new workspace.
const ContestRoute = (): JSX.Element => <ProblemWorkspace />;
const ProblemRoute = (): JSX.Element => <ProblemWorkspace />;

const mount = (app: ReturnType<typeof createContestApp>) => {
  const router = createMemoryRouter(
    [
      {
        path: "/ejudge",
        Component: Shell,
        children: [
          { index: true, element: <p>Каталог</p> },
          { path: "contests/:contestId", Component: ContestRoute },
          { path: "contests/:contestId/problem/:problemId?", Component: ProblemRoute },
        ],
      },
    ],
    { initialEntries: ["/ejudge", `/ejudge/contests/${TEST_CONTEST_REF.contestId}`] },
  );
  const view = render(
    <ContestAppProvider app={app} router={adapter}>
      <RouterProvider router={router} />
    </ContestAppProvider>,
  );
  return { router, view };
};

const showsProblem = async (id: string) => {
  await waitFor(() => {
    expect(screen.getByTestId("location")).toHaveTextContent(`/ejudge/contests/2401/problem/${id}`);
  });
  // Let the redirected workspace mount while the reads are still in flight.
  await new Promise((resolve) => setTimeout(resolve, 50));
};

it("opens the entry problem from the contest link with one read of its details and statement", async () => {
  const base = createMockSession();
  const status = await base.status();
  const problemGate = Promise.withResolvers<ProblemDetails>();
  const statementGate = Promise.withResolvers<Statement>();
  const loadProblem = vi.fn<ContestSession["problem"]>(async () => await problemGate.promise);
  const loadStatement = vi.fn<ContestSession["statement"]>(async () => await statementGate.promise);
  const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
  app.setSession({
    ...base,
    status: vi.fn<ContestSession["status"]>().mockResolvedValue({ ...status, problems: [problem] }),
    problem: loadProblem,
    statement: loadStatement,
  });
  const { router, view } = mount(app);
  try {
    await showsProblem("1");
    problemGate.resolve(problem);
    statementGate.resolve({ format: "text", body: "a + b" });
    expect(await screen.findByText("a + b")).toBeVisible();
    expect(loadProblem).toHaveBeenCalledOnce();
    expect(loadStatement).toHaveBeenCalledOnce();
    // The redirect replaced the contest link, so Back returns to the catalog.
    await router.navigate(-1);
    expect(await screen.findByText("Каталог")).toBeVisible();
  } finally {
    view.unmount();
    app.dispose();
  }
});

it("resumes the last problem while submissions load and reads them once", async () => {
  const base = createMockSession();
  const status = await base.status();
  const second = { ...problem, id: problemId("2"), shortName: "B" };
  const key = `bj:last-problem:${JSON.stringify([
    TEST_INSTANCE.origin,
    TEST_INSTANCE.entryPath,
    TEST_CONTEST_REF.contestId,
    base.user.id,
  ])}`;
  localStorage.setItem(key, second.id);
  const runsGate = Promise.withResolvers<readonly RunSummary[]>();
  const loadRuns = vi.fn<ContestSession["runs"]>(async () => await runsGate.promise);
  const loadProblem = vi.fn<ContestSession["problem"]>().mockResolvedValue(second);
  const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
  app.setSession({
    ...base,
    hasDeferredDiscovery: true as const,
    status: vi
      .fn<ContestSession["status"]>()
      .mockResolvedValue({ ...status, problems: [problem, second] }),
    problem: loadProblem,
    runs: loadRuns,
  });
  const { view } = mount(app);
  try {
    await showsProblem("2");
    runsGate.resolve([]);
    await waitFor(() => {
      expect(app.queryClient.isFetching()).toBe(0);
    });
    expect(loadRuns).toHaveBeenCalledOnce();
    expect(loadProblem).toHaveBeenCalledOnce();
    expect(loadProblem.mock.calls[0]?.[0]).toBe(second.id);
  } finally {
    view.unmount();
    localStorage.removeItem(key);
    app.dispose();
  }
});
