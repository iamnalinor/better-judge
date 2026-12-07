import type { JSX } from "react";

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type ContestSession,
  languageId,
  type ProblemDetails,
  problemId,
  providerError,
} from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";
import { reactRouterAdapter } from "@better-judge/ui/react-router";
import { ProblemWorkspace } from "@better-judge/ui/screens";

import { buildDraftKey } from "../src/screens/workspace/drafts.ts";
import {
  createMockProvider,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
  TEST_USER,
} from "./support/mock-provider.ts";

const CODE = "int main(void) { return 0; }";
const SETTLE_STEPS = 8;

const problem: ProblemDetails = {
  id: problemId("1"),
  shortName: "A",
  title: "A+B",
  viewable: true,
  submittable: true,
  limits: {},
  languages: [languageId("1")],
};

const advance = async (ms: number): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

/**
Lets requests resolve and the screen show their answers. A zero-delay timer scheduled while the
fake clock is ticking is queued one millisecond ahead, so each step moves the clock by one.
*/
const settle = async (): Promise<void> => {
  for (let step = 0; step < SETTLE_STEPS; step += 1) {
    await advance(1);
  }
};

const adapter = reactRouterAdapter("/ejudge");

const LocationLine = (): JSX.Element => {
  const location = adapter.useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
};

/** A contest with one submittable problem in the language the draft is written in. */
const contestWithDraft = async (submit: ContestSession["submit"], runs: ContestSession["runs"]) => {
  const base = createMockSession();
  const baseStatus = await base.status();
  return {
    ...base,
    problem: () => Promise.resolve(problem),
    runs,
    status: () =>
      Promise.resolve({
        ...baseStatus,
        problems: [
          { id: problem.id, shortName: "A", title: "A+B", viewable: true, submittable: true },
        ],
      }),
    submit,
  };
};

const mountWorkspace = (session: ContestSession) => {
  const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
  app.setSession(session);
  const view = render(
    <ContestAppProvider app={app} router={adapter}>
      <MemoryRouter initialEntries={["/ejudge/2401/1"]}>
        <LocationLine />
        <ProblemWorkspace contestId={TEST_CONTEST_REF.contestId} problemId="1" />
      </MemoryRouter>
    </ContestAppProvider>,
  );
  return { ...view, app };
};

describe("submission with an unknown outcome", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.setItem(
      buildDraftKey(TEST_CONTEST_REF, problem.id, TEST_USER.id),
      JSON.stringify({ code: CODE, languageId: "1" }),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it("explains a passed deadline in the disabled submit action's tooltip", async () => {
    const submit = vi.fn<ContestSession["submit"]>();
    const base = await contestWithDraft(submit, () => Promise.resolve([]));
    const { app } = mountWorkspace({
      ...base,
      deadlines: {
        load: () =>
          Promise.resolve([{ at: Date.now() - 60_000, title: "Дедлайн", blocksSubmission: true }]),
      },
      problem: () => Promise.resolve({ ...problem, submittable: false }),
    });
    await settle();

    const send = screen.getByRole("button", { name: "Отправить" });
    expect(send).toBeDisabled();
    const tooltip = screen.getByText(/^Дедлайн был /u);
    expect(tooltip).toHaveAttribute("role", "tooltip");
    expect(tooltip).toHaveAttribute("aria-hidden", "true");
    expect(send.parentElement).toHaveAttribute("aria-describedby", tooltip.id);
    fireEvent.click(send);
    expect(submit).not.toHaveBeenCalled();
    app.dispose();
  });

  it("sends the submission once, offers to check the runs, and resends only on an explicit click", async () => {
    const submit = vi.fn<ContestSession["submit"]>(() =>
      Promise.reject(
        // The connection dropped after the request had left the client.
        providerError({ kind: "submitOutcomeUnknown", retryable: false }, null),
      ),
    );
    const runs = vi.fn<ContestSession["runs"]>(() => Promise.resolve([]));
    const { app } = mountWorkspace(await contestWithDraft(submit, runs));
    await settle();

    const send = screen.getByRole("button", { name: "Отправить" });
    expect(send).toBeEnabled();
    fireEvent.click(send);
    await settle();

    expect(submit).toHaveBeenCalledOnce();
    expect(submit.mock.calls[0]?.[0]).toEqual({
      problemId: problem.id,
      languageId: languageId("1"),
      source: CODE,
    });
    const banner = screen.getByRole("alert");
    expect(banner).toHaveTextContent("Результат отправки неизвестен");
    // The server may already have the submission: the banner offers no retry.
    expect(within(banner).queryByRole("button", { name: "Повторить" })).toBeNull();

    // Ten seconds later nothing has been sent again, the code is intact and the banner stays.
    await advance(10_000);
    expect(submit).toHaveBeenCalledOnce();
    expect(screen.getByRole("alert")).toHaveTextContent("Результат отправки неизвестен");
    expect(screen.getByRole("textbox", { name: "Редактор кода" })).toHaveValue(CODE);

    // The way forward is to look at the runs list: it is requested again and opened.
    const runsBefore = runs.mock.calls.length;
    fireEvent.click(
      within(screen.getByRole("alert")).getByRole("button", { name: "Проверить посылки" }),
    );
    await settle();
    expect(screen.getByTestId("location")).toHaveTextContent("/ejudge/2401/1?tab=runs");
    expect(runs.mock.calls.length).toBeGreaterThan(runsBefore);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(submit).toHaveBeenCalledOnce();

    // A second submission is a deliberate action of the user.
    fireEvent.click(screen.getByRole("button", { name: "Отправить" }));
    await settle();
    expect(submit).toHaveBeenCalledTimes(2);
    app.dispose();
  });
});
