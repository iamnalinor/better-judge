import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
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
import { reactRouterAdapter } from "@better-judge/ui/react-router";
import { ProblemWorkspace } from "@better-judge/ui/screens";

import {
  createMockProvider,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
} from "./support/mock-provider.ts";

const adapter = reactRouterAdapter("/ejudge");

const details = (shortName: string): ProblemDetails => ({
  id: problemId(shortName),
  shortName,
  title: `Task ${shortName}`,
  viewable: true,
  submittable: true,
  limits: {},
  languages: [],
});

const tasks = ["A", "B", "C", "D"].map((name) => details(name));

const submissions: RunSummary[] = tasks.map(({ id }, index) => ({
  id: runId(String(index + 1)),
  problemId: id,
  submittedAt: 1_700_000_000_000 + index * 1000,
  verdict: { kind: "WA" },
}));

const rateLimited = (retryAt: number) =>
  providerError({ kind: "rateLimited", retryable: false }, null, { retryAt });

it("waits for the latest Retry-After and then repeats only the failed reads one at a time", async () => {
  // A wide screen shows the problem list as a sidebar.
  const original = globalThis.matchMedia;
  const media = vi
    .spyOn(globalThis, "matchMedia")
    .mockImplementation((query) =>
      Object.defineProperty(original(query), "matches", { value: true }),
    );
  const user = userEvent.setup();
  const now = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  const base = createMockSession();
  const status = await base.status();
  const failures = new Map([
    ["B", rateLimited(now + 5000)],
    ["C", rateLimited(now + 20_000)],
    ["D", rateLimited(now + 1000)],
  ]);
  const retried = new Map(tasks.map(({ id }) => [id, Promise.withResolvers<ProblemDetails>()]));
  const reads = new Map<string, number>();
  const readsOf = (id: string): number => reads.get(id) ?? 0;
  const read = vi.fn<ContestSession["problem"]>(async (id) => {
    reads.set(id, readsOf(id) + 1);
    const failure = failures.get(id);
    if (failure !== undefined) {
      failures.delete(id);
      throw failure;
    }
    const retry = readsOf(id) > 1 ? retried.get(id) : undefined;
    return retry === undefined ? details(id) : await retry.promise;
  });
  const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
  app.setSession({
    ...base,
    hasDeferredDiscovery: true as const,
    runs: () => Promise.resolve(submissions),
    status: () => Promise.resolve({ ...status, problems: tasks }),
    problem: read,
    statement: (id) => Promise.resolve({ format: "text", body: `Statement ${id}` }),
  });
  const view = render(
    <ContestAppProvider app={app} router={adapter}>
      <MemoryRouter initialEntries={["/ejudge/contests/2401/problem/A"]}>
        <ProblemWorkspace contestId={TEST_CONTEST_REF.contestId} problemId="A" />
      </MemoryRouter>
    </ContestAppProvider>,
  );
  try {
    const list = within(await screen.findByRole("complementary", { name: "Задачи" }));
    await waitFor(() => {
      expect(list.getByRole("alert")).toHaveTextContent(
        "Не удалось загрузить результаты по задачам B, C, D.",
      );
    });
    const diagnostic = list.getByRole("alert");
    const retry = within(diagnostic).getByRole("button", { name: /Повторить/u });
    expect(retry).toHaveTextContent("Повторить через 20 с");
    expect(retry).toBeDisabled();

    clock.mockReturnValue(now + 20_000);
    await waitFor(() => {
      expect(retry).toBeEnabled();
    });
    await user.click(retry);
    await waitFor(() => {
      expect(readsOf("B")).toBe(2);
    });
    expect(readsOf("C")).toBe(1);
    // Look the panel up again: a removed and re-rendered button would pass on the old node.
    const busy = within(list.getByRole("alert")).getByRole("button", { name: /Повторить/u });
    expect(busy).toHaveAttribute("aria-busy", "true");
    expect(busy).toBeDisabled();
    expect(list.getByRole("alert")).toHaveTextContent(
      "Не удалось загрузить результаты по задачам B, C, D.",
    );
    for (const name of ["Task A", "Task B", "Task C", "Task D"]) {
      expect(list.getByText(name)).toBeVisible();
    }
    await user.click(busy);
    expect(readsOf("B")).toBe(2);
    retried.get(problemId("B"))?.resolve(details("B"));
    await waitFor(() => {
      expect(readsOf("C")).toBe(2);
    });
    expect(readsOf("D")).toBe(1);
    retried.get(problemId("C"))?.resolve(details("C"));
    await waitFor(() => {
      expect(readsOf("D")).toBe(2);
    });
    retried.get(problemId("D"))?.resolve(details("D"));
    await waitFor(() => {
      expect(list.queryByRole("alert")).toBeNull();
    });
    expect(readsOf("A")).toBe(1);
  } finally {
    for (const { resolve } of retried.values()) {
      resolve(tasks[0] ?? details("A"));
    }
    view.unmount();
    clock.mockRestore();
    media.mockRestore();
    app.dispose();
  }
});
