import { onlineManager } from "@tanstack/react-query";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type ContestSession,
  languageId,
  type ProblemDetails,
  providerError,
  runId,
  type SubmitReceipt,
} from "@better-judge/contract";
import { contestQueryKeys } from "@better-judge/ui";

import { createMockSession, TEST_CONTEST_REF, TEST_USER } from "./support/mock-provider.ts";
import {
  advance,
  clearDraft,
  CODE,
  contestWithDraft,
  mountWorkspace,
  prepareDraft,
  problem,
  settle,
  trackStatementScroll,
} from "./support/submission-workspace.tsx";

describe("workspace submission", () => {
  beforeEach(prepareDraft);
  afterEach(clearDraft);

  it("uses the course date for a problem deadline next to its statement", async () => {
    const base = await contestWithDraft(vi.fn(), () => Promise.resolve([]));
    const { app } = mountWorkspace({
      ...base,
      deadlines: {
        load: () =>
          Promise.resolve([
            {
              at: Date.now() + 2 * 86_400_000,
              title: "Дедлайн",
              problemId: problem.id,
              formatDate: () => "26 дек, 00:30 МСК",
            },
          ]),
      },
    });
    await settle();
    expect(screen.getByText("· 26 дек, 00:30 МСК")).toBeVisible();
    app.dispose();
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

  it("refreshes the ACM result once when the first reply is already final", async () => {
    const id = runId("17");
    let hasSubmitted = false;
    const final = {
      id,
      problemId: problem.id,
      submittedAt: 2000,
      verdict: { kind: "OK" },
    } as const;
    const base = await contestWithDraft(
      () => {
        hasSubmitted = true;
        return Promise.resolve({ runId: id });
      },
      () => Promise.resolve(hasSubmitted ? [final] : []),
    );
    const load = vi
      .fn<ContestSession["problem"]>()
      .mockResolvedValueOnce({ ...problem, solved: false })
      .mockResolvedValue({ ...problem, solved: true, bestRun: id });
    const run = vi.fn<ContestSession["run"]>().mockResolvedValue({
      ...final,
      protocolDepth: "verdict",
    });
    const { app } = mountWorkspace({
      ...base,
      run,
      problem: load,
      status: async () => ({ ...(await base.status()), scoreSystem: "binary" }),
    });
    await settle();
    trackStatementScroll();
    expect(screen.queryByRole("button", { name: "OK" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Отправить" }));
    await settle();
    expect(screen.getByRole("button", { name: "OK" })).toBeVisible();
    expect(run).toHaveBeenCalledOnce();
    expect(load).toHaveBeenCalledTimes(2);
    app.dispose();
  });

  it("opens the receipt and invalidates only the submitted contest's preview", async () => {
    const { app } = mountWorkspace(
      await contestWithDraft(
        () => Promise.resolve({ runId: runId("17") }),
        () => Promise.resolve([]),
      ),
    );
    await settle();
    const preview = contestQueryKeys.catalogPreview(TEST_CONTEST_REF, TEST_USER.id);
    const otherPreview = contestQueryKeys.catalogPreview(
      { ...TEST_CONTEST_REF, contestId: "999" },
      TEST_USER.id,
    );
    app.queryClient.setQueryData(preview, { runs: [] });
    app.queryClient.setQueryData(otherPreview, { runs: [] });
    const scroll = trackStatementScroll();
    fireEvent.click(screen.getByRole("button", { name: "Отправить" }));
    await settle();
    expect(screen.getByTestId("location").textContent).toBe(
      "/ejudge/contests/2401/problem/1?tab=runs&run=17",
    );
    expect(app.queryClient.getQueryState(preview)?.isInvalidated).toBe(true);
    expect(app.queryClient.getQueryState(otherPreview)?.isInvalidated).toBe(false);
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
    expect(screen.getByTestId("location").textContent).toBe("/ejudge/contests/2401/problem/2");
    expect(screen.getByRole("button", { name: "Отправить" })).toBeVisible();
    expect(runs.mock.calls.map(([filter]) => filter)).toEqual([{}]);
    const key = contestQueryKeys.runs(TEST_CONTEST_REF, TEST_USER.id);
    expect(app.queryClient.getQueryState(key)?.dataUpdatedAt).toBeGreaterThan(0);
    expect(scroll).not.toHaveBeenCalled();
    app.dispose();
  });

  it.each(["unchanged", "sameUser", "otherUser"] as const)(
    "refreshes A from a late final receipt on B only for the same user epoch (session: %s)",
    async (mode) => {
      const receipt = Promise.withResolvers<SubmitReceipt>();
      const refreshed = Promise.withResolvers<ProblemDetails>();
      const id = runId("17");
      let isListed = false;
      const base = await contestWithDraft(
        () => receipt.promise,
        () =>
          Promise.resolve(
            isListed
              ? [
                  {
                    id,
                    problemId: problem.id,
                    submittedAt: 2000,
                    verdict: { kind: "PT" },
                    score: 55,
                  },
                ]
              : [],
          ),
      );
      const run = vi.fn(base.run);
      const load = vi.fn<ContestSession["problem"]>(async (problemId) => {
        const current = await base.problem(problemId);
        if (problemId !== problem.id) {
          return current;
        }
        return isListed ? await refreshed.promise : { ...current, bestScore: 0, fullScore: 75 };
      });
      const session: ContestSession = {
        ...base,
        run,
        problem: load,
        status: async () => {
          const status = await base.status();
          return {
            ...status,
            scoreSystem: "points",
            problems: status.problems.map((item) =>
              item.id === problem.id ? { ...item, bestScore: 0, fullScore: 75 } : item,
            ),
          };
        },
      };
      const { app } = mountWorkspace(session);
      await settle();
      fireEvent.click(screen.getByRole("button", { name: "Отправить" }));
      await settle();
      fireEvent.click(screen.getByRole("button", { name: /^B\./u }));
      await settle();
      expect(screen.getByRole("button", { name: /A\..*0\/75/u })).toBeVisible();
      load.mockClear();

      isListed = true;
      receipt.resolve({ runId: id });
      await settle();
      expect(load.mock.calls.map(([id]) => id)).toEqual([problem.id]);
      if (mode === "sameUser") {
        act(() => {
          app.setSession({ ...session });
        });
      } else if (mode === "otherUser") {
        act(() => {
          app.setSession({ ...session, user: { ...TEST_USER, id: "other-user" } });
        });
      }
      refreshed.resolve({ ...problem, bestScore: 42, fullScore: 75 });
      await settle();

      const shouldUpdate = mode !== "otherUser";
      expect(screen.getByTestId("location").textContent).toBe("/ejudge/contests/2401/problem/2");
      expect(screen.getByRole("button", { name: /^A\./u })).toHaveAccessibleName(
        shouldUpdate ? /42\/75/u : /0\/75/u,
      );
      const key = contestQueryKeys.problem(TEST_CONTEST_REF, TEST_USER.id, problem.id);
      expect(app.queryClient.getQueryData<ProblemDetails>(key)?.bestScore).toBe(
        shouldUpdate ? 42 : 0,
      );
      expect(run).not.toHaveBeenCalled();
      expect(load.mock.calls.filter(([pid]) => pid === problem.id)).toHaveLength(1);
      app.dispose();
    },
  );

  it.each([true, false])("blocks click and shortcut while sent (wide: %s)", async (wide) => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: wide,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const submit = vi.fn(createMockSession().submit);
    const { app } = mountWorkspace(await contestWithDraft(submit, () => Promise.resolve([])));
    await settle();
    trackStatementScroll();
    fireEvent.click(screen.getByRole("button", { name: "Отправить" }));
    await settle();

    const shortcut = (): void => {
      fireEvent.keyDown(screen.getByRole("textbox", { name: "Редактор кода" }), {
        ctrlKey: true,
        shiftKey: true,
        key: "Enter",
      });
    };
    await advance(1000);
    const sent = screen.getByRole("button", { name: "Отправлено" });
    expect(sent).toBeDisabled();
    fireEvent.click(sent);
    shortcut();
    await settle();
    expect(submit).toHaveBeenCalledOnce();

    await advance(100);
    const ready = screen.getByRole("button", { name: "Отправить" });
    expect(ready).toBeEnabled();
    if (wide) {
      shortcut();
    } else {
      fireEvent.click(ready);
    }
    await settle();
    expect(submit).toHaveBeenCalledTimes(2);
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
    expect(screen.getByTestId("location").textContent).toBe(
      "/ejudge/contests/2401/problem/1?tab=runs&run=1",
    );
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
    expect(screen.getByTestId("location").textContent).toBe("/ejudge/contests/2401/problem/1");
    expect(screen.getByRole("button", { name: "Отправить" })).toBeEnabled();
    app.dispose();
  });

  it("retries problem details alone while keeping the statement and editor open", async () => {
    const session = await contestWithDraft(createMockSession().submit, () => Promise.resolve([]));
    const details = Promise.withResolvers<ProblemDetails>();
    const load = vi
      .fn<ContestSession["problem"]>(() => details.promise)
      .mockRejectedValueOnce(
        providerError({ kind: "timeout", retryable: false }, null, {
          timeoutMs: 1200,
          requestDiagnostic: {
            operation: "problem-status-json",
            resource: "https://judge.example/cgi-bin/client",
          },
        }),
      );
    const statement = vi.fn(session.statement);
    const { app } = mountWorkspace({ ...session, statement, problem: load });
    await settle();
    expect(screen.getByText("a + b")).toBeVisible();
    expect(screen.getByRole("button", { name: "Отправить" })).toBeDisabled();
    expect(screen.getByRole("heading", { name: "Таймаут запроса к серверу" })).toBeVisible();
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(
      "Timeout after 1200 ms on https://judge.example/cgi-bin/client by problem-status-json",
    );
    expect(alert).not.toHaveTextContent("Не удалось загрузить данные задачи");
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
    expect(screen.getByTestId("location")).toHaveTextContent(
      "/ejudge/contests/2401/problem/1?tab=runs",
    );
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
