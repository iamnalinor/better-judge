import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { providerError, type RunSummary } from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";
import { RunsView } from "@better-judge/ui/screens";

import {
  createMockProvider,
  createMockRouter,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
} from "./support/mock-provider.ts";

it("keeps the error panel with a busy button while the repeated read of the runs runs", async () => {
  const gate = Promise.withResolvers<readonly RunSummary[]>();
  const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
  const runs = vi
    .fn<ReturnType<typeof createMockSession>["runs"]>()
    .mockRejectedValueOnce(providerError({ kind: "forbidden", retryable: false }, null))
    .mockImplementation(async () => await gate.promise);
  app.setSession({ ...createMockSession(), runs });
  const view = render(
    <ContestAppProvider app={app} router={createMockRouter("/ejudge")}>
      <RunsView contestId={TEST_CONTEST_REF.contestId} />
    </ContestAppProvider>,
  );
  try {
    const alert = await screen.findByRole("alert");
    await userEvent.click(within(alert).getByRole("button", { name: "Повторить" }));
    expect(await screen.findByRole("button", { name: "Повторить", busy: true })).toBeDisabled();
    expect(screen.getByRole("alert")).toBeVisible();
    expect(screen.queryByRole("status", { name: "Загрузка посылок" })).toBeNull();
    gate.resolve([]);
    expect(await screen.findByText("Посылок пока нет")).toBeVisible();
  } finally {
    gate.resolve([]);
    view.unmount();
    app.dispose();
  }
});
