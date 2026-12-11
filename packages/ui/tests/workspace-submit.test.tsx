import type { JSX } from "react";

import { onlineManager } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type ContestSession,
  languageId,
  type ProblemDetails,
  problemId,
  providerError,
  runId,
  type SubmitReceipt,
} from "@better-judge/contract";
import { ContestAppProvider, contestQueryKeys, createContestApp } from "@better-judge/ui";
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

const secondProblem = { ...problem, id: problemId("2"), shortName: "B", title: "Sum" };
const contestWithDraft = async (submit: ContestSession["submit"], runs: ContestSession["runs"]) => {
  const base = createMockSession();
  const baseStatus = await base.status();
  return {
    ...base,
    problem: (id: ProblemDetails["id"]) =>
      Promise.resolve(id === problem.id ? problem : secondProblem),
    runs,
    status: () =>
      Promise.resolve({
        ...baseStatus,
        problems: [problem, secondProblem],
      }),
    submit,
  };
};

const trackStatementScroll = () => {
  const pane = document.querySelector("[data-bj-statement]");
  if (pane === null) {
    throw new Error("Missing statement pane");
  }
  const scroll = vi.fn();
  Object.defineProperty(pane, "scrollIntoView", { value: scroll });
  return scroll;
};

const mountWorkspace = (session: ContestSession) => {
  const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
  app.setSession(session);
  const view = render(
    <ContestAppProvider app={app} router={adapter}>
      <MemoryRouter initialEntries={["/ejudge/2401/1"]}>
        <LocationLine />
        <ProblemWorkspace />
      </MemoryRouter>
    </ContestAppProvider>,
  );
  return { ...view, app };
};

describe("workspace submission", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.setItem(
      buildDraftKey(TEST_CONTEST_REF, problem.id, TEST_USER.id),
      JSON.stringify({ code: CODE, languageId: "1" }),
    );
  });

  afterEach(() => {
    onlineManager.setOnline(true);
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

  it("opens a receipt in the same workspace", async () => {
    const { app } = mountWorkspace(
      await contestWithDraft(
        () => Promise.resolve({ runId: runId("17") }),
        () => Promise.resolve([]),
      ),
    );
    await settle();
    const scroll = trackStatementScroll();
    fireEvent.click(screen.getByRole("button", { name: "Отправить" }));
    await settle();
    expect(screen.getByTestId("location").textContent).toBe("/ejudge/2401/1?tab=runs&run=17");
    expect(scroll).toHaveBeenCalledOnce();
    app.dispose();
  });

  it("invalidates the submitted problem without opening its receipt under another problem", async () => {
    const receipt = Promise.withResolvers<SubmitReceipt>();
    const runs = vi.fn<ContestSession["runs"]>(() => Promise.resolve([]));
    const { app } = mountWorkspace(await contestWithDraft(() => receipt.promise, runs));
    await settle();
    const scroll = trackStatementScroll();
    fireEvent.click(screen.getByRole("button", { name: "Отправить" }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /^B\./u }));
    await settle();
    runs.mockClear();
    receipt.resolve({ runId: runId("17") });
    await settle();
    expect(screen.getByTestId("location").textContent).toBe("/ejudge/2401/2");
    expect(screen.getByRole("button", { name: "Отправить" })).toBeVisible();
    expect(runs.mock.calls.map(([filter]) => filter)).toEqual([{}]);
    const key = contestQueryKeys.runs(TEST_CONTEST_REF, TEST_USER.id, problem.id);
    expect(app.queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    expect(scroll).not.toHaveBeenCalled();
    app.dispose();
  });

  it("resumes once after reconnect if the session is unchanged", async () => {
    const submit = vi.fn(createMockSession().submit);
    const { app } = mountWorkspace(await contestWithDraft(submit, () => Promise.resolve([])));
    await settle();
    const scroll = trackStatementScroll();
    onlineManager.setOnline(false);
    fireEvent.click(screen.getByRole("button", { name: "Отправить" }));
    await settle();
    expect(submit).not.toHaveBeenCalled();
    onlineManager.setOnline(true);
    await settle();
    expect(submit).toHaveBeenCalledOnce();
    expect(screen.getByTestId("location").textContent).toBe("/ejudge/2401/1?tab=runs&run=1");
    expect(scroll).toHaveBeenCalledOnce();
    app.dispose();
  });

  it.each(["another", TEST_USER.id])(
    "rejects a deferred submission after logout and reconnect as %s",
    async (id) => {
      const submit = vi.fn(createMockSession().submit);
      const session = await contestWithDraft(submit, () => Promise.resolve([]));
      const { app } = mountWorkspace(session);
      await settle();
      onlineManager.setOnline(false);
      fireEvent.click(screen.getByRole("button", { name: "Отправить" }));
      await settle();
      const nextSubmit = vi.fn(createMockSession().submit);
      await act(async () => {
        await app.logout(TEST_CONTEST_REF);
        app.setSession({ ...session, user: { ...TEST_USER, id }, submit: nextSubmit });
        onlineManager.setOnline(true);
      });
      await settle();
      expect(nextSubmit).not.toHaveBeenCalled();
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(submit).not.toHaveBeenCalled();
      app.dispose();
    },
  );

  it("does not deliver a late receipt to a replacement session for the same user", async () => {
    const receipt = Promise.withResolvers<SubmitReceipt>();
    const session = await contestWithDraft(
      () => receipt.promise,
      () => Promise.resolve([]),
    );
    const { app } = mountWorkspace(session);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Отправить" }));
    await settle();
    act(() => {
      app.setSession({ ...session });
    });
    receipt.resolve({ runId: runId("17") });
    await settle();
    expect(screen.getByTestId("location").textContent).toBe("/ejudge/2401/1");
    expect(screen.getByRole("button", { name: "Отправить" })).toBeEnabled();
    app.dispose();
  });

  it("retries problem details alone while keeping the statement and editor open", async () => {
    const session = await contestWithDraft(createMockSession().submit, () => Promise.resolve([]));
    const details = Promise.withResolvers<ProblemDetails>();
    const load = vi
      .fn<ContestSession["problem"]>(() => details.promise)
      .mockRejectedValueOnce(providerError({ kind: "timeout", retryable: false }, null));
    const statement = vi.fn(session.statement);
    const { app } = mountWorkspace({ ...session, statement, problem: load });
    await settle();
    expect(screen.getByText("a + b")).toBeVisible();
    expect(screen.getByRole("button", { name: "Отправить" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Не удалось загрузить данные задачи. Сервер не ответил вовремя",
    );
    fireEvent.click(screen.getByRole("button", { name: "Повторить" }));
    await settle();
    expect(screen.getByText("a + b")).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Редактор кода" })).toHaveValue(CODE);
    details.resolve(problem);
    await settle();
    expect(load).toHaveBeenCalledTimes(2);
    expect(statement).toHaveBeenCalledOnce();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Отправить" })).toBeEnabled();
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
