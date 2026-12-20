import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";

import {
  type ProblemDetails,
  problemId,
  providerError,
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

it("keeps the statement error panel with a busy button while the statement is read again", async () => {
  const gate = Promise.withResolvers<Statement>();
  const statement = vi
    .fn<ReturnType<typeof createMockSession>["statement"]>()
    .mockRejectedValueOnce(providerError({ kind: "forbidden", retryable: false }, null))
    .mockImplementation(async () => await gate.promise);
  const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
  const base = createMockSession();
  const task: ProblemDetails = {
    id: problemId("A"),
    shortName: "A",
    title: "Task A",
    viewable: true,
    submittable: true,
    limits: {},
    languages: [],
  };
  const status = await base.status();
  app.setSession({
    ...base,
    status: () => Promise.resolve({ ...status, problems: [task] }),
    problem: () => Promise.resolve(task),
    runs: () => Promise.resolve([]),
    statement,
  });
  const view = render(
    <ContestAppProvider app={app} router={reactRouterAdapter("/ejudge")}>
      <MemoryRouter initialEntries={["/ejudge/contests/2401/problem/A"]}>
        <ProblemWorkspace contestId={TEST_CONTEST_REF.contestId} problemId="A" />
      </MemoryRouter>
    </ContestAppProvider>,
  );
  try {
    const alert = await screen.findByRole("alert", {}, { timeout: 3000 });
    expect(alert).toHaveTextContent("Эта задача недоступна");
    await userEvent.click(within(alert).getByRole("button", { name: "Повторить" }));
    // Found again: the panel and its button stay mounted during the repeated read.
    const busy = await screen.findByRole("button", { name: "Повторить", busy: true });
    expect(busy).toBeDisabled();
    expect(screen.getByRole("alert")).toBeVisible();
    await userEvent.click(busy);
    expect(statement).toHaveBeenCalledTimes(2);
    gate.resolve({ format: "text", body: "Условие загружено" });
    expect(await screen.findByText("Условие загружено")).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  } finally {
    gate.resolve({ format: "text", body: "" });
    view.unmount();
    app.dispose();
  }
});
