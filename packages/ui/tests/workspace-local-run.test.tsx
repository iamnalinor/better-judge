import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { languageId, problemId, type Runner, type RunReport } from "@better-judge/contract";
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

const mountWorkspace = async (runner?: Runner, hasSamples = true) => {
  const app = createContestApp({
    provider: createMockProvider(),
    instance: TEST_INSTANCE,
    ...(runner !== undefined && { runner }),
  });
  const base = createMockSession();
  const status = await base.status();
  const sampleProblem = {
    id: problemId("1"),
    shortName: "A",
    title: "A+B",
    viewable: true,
    submittable: true,
    limits: { timeMs: 1000, memoryBytes: 64 * 1024 * 1024 },
    languages: [languageId("1")],
    samples: hasSamples ? [{ input: "2 3\n", expected: "5\n" }] : [],
  };
  app.setSession({
    ...base,
    status: () =>
      Promise.resolve({
        ...status,
        problems: [sampleProblem],
        languages: [
          {
            id: languageId("1"),
            shortName: "gcc",
            name: "GNU C",
            toolchain: { family: "c", kind: "gcc", version: "13" },
          },
        ],
      }),
    problem: () => Promise.resolve(sampleProblem),
    statement: () =>
      Promise.resolve({
        format: "text",
        body: "Sum two numbers",
        samples: sampleProblem.samples,
      }),
  });

  render(
    <ContestAppProvider app={app} router={adapter}>
      <MemoryRouter initialEntries={["/ejudge/2401/1"]}>
        <ProblemWorkspace contestId={TEST_CONTEST_REF.contestId} problemId="1" />
      </MemoryRouter>
    </ContestAppProvider>,
  );

  return { app };
};

describe("workspace shared LocalRunPanel integration", () => {
  beforeEach(() => {
    localStorage.clear();
  });
  it("keeps sample preview and custom input available when no runner is provided", async () => {
    const user = userEvent.setup();
    const { app } = await mountWorkspace();

    expect(await screen.findByRole("tab", { name: "Вывод запуска", selected: true })).toBeVisible();
    await user.click(await screen.findByRole("tab", { name: "Тесты 1" }));
    const localRunRegion = screen.getByRole("region", { name: "Локальный запуск" });
    expect(within(localRunRegion).getByRole("textbox", { name: "Ввод" })).toHaveValue("2 3\n");
    expect(within(localRunRegion).getByRole("textbox", { name: "Ожидаемый вывод" })).toHaveValue(
      "5\n",
    );
    expect(screen.queryByRole("button", { name: "Запустить" })).toBeNull();

    await user.click(screen.getByRole("tab", { name: "Вывод запуска" }));
    expect(screen.getByText("Локальный запуск недоступен.")).toBeVisible();
    await user.click(screen.getByRole("tab", { name: "Тесты 1" }));
    await user.click(screen.getByRole("button", { name: "Добавить тест" }));
    const customInput = screen.getByRole("textbox", { name: "Ввод" });
    await user.type(customInput, "10 20");
    expect(customInput).toHaveValue("10 20");
    await user.click(screen.getByRole("button", { name: "Удалить Тест 1" }));
    expect(screen.queryByRole("button", { name: "Тест 1" })).toBeNull();
    fireEvent.keyDown(document.body, { code: "KeyZ", key: "z", ctrlKey: true });
    expect(screen.getByRole("button", { name: "Тест 1" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("textbox", { name: "Ввод" })).toHaveValue("10 20");
    app.dispose();
  });

  it("opens a new test before running and only checks a non-empty expected field", async () => {
    const user = userEvent.setup();
    const run = vi.fn<Runner["run"]>(() =>
      Promise.resolve({ kind: "executed", approximate: false, tests: [] }),
    );
    const { app } = await mountWorkspace({ families: ["c"], run }, false);

    const runButton = await screen.findByRole("button", { name: "Запустить" });
    await user.click(runButton);
    expect(run).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Тест 1" })).toBeVisible();

    expect(screen.queryByRole("checkbox", { name: "Проверять вывод" })).toBeNull();
    const expected = screen.getByRole("textbox", { name: "Ожидаемый вывод" });
    expect(expected).toHaveAttribute("placeholder", "Можно не заполнять");
    await user.type(expected, "5");
    await user.click(runButton);
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({ tests: [{ id: "custom-1", input: "", expected: "5" }] }),
      expect.any(AbortSignal),
    );

    await user.click(screen.getByRole("tab", { name: "Тесты 1" }));
    await user.clear(expected);
    await user.click(runButton);
    expect(run).toHaveBeenLastCalledWith(
      expect.objectContaining({ tests: [{ id: "custom-1", input: "" }] }),
      expect.any(AbortSignal),
    );
    app.dispose();
  });

  it("runs samples via the shared LocalRunPanel, supports cancellation, and renders diffs", async () => {
    const user = userEvent.setup();
    const deferred = Promise.withResolvers<RunReport>();
    const run = vi.fn<Runner["run"]>((_job, signal) => {
      signal?.addEventListener("abort", () => {
        deferred.reject(new DOMException("Aborted", "AbortError"));
      });
      return deferred.promise;
    });
    const { app } = await mountWorkspace({ families: ["c"], run });

    const runButton = await screen.findByRole("button", { name: "Запустить" });
    await user.click(runButton);
    expect(await screen.findByRole("button", { name: "Остановить" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Остановить" }));
    expect(await screen.findByText("Локальный запуск отменён.")).toBeVisible();

    run.mockResolvedValueOnce({
      kind: "executed",
      approximate: false,
      tests: [
        {
          id: "sample-1",
          verdict: "WA",
          stdout: "4\n",
          expected: "5\n",
          stderr: "",
        },
      ],
    });
    await user.click(screen.getByRole("button", { name: "Запустить" }));
    await waitFor(() => {
      expect(screen.getByText("Пройден 0 из 1 тестов")).toBeVisible();
    });
    expect(screen.getByRole("region", { name: "Сравнение вывода" })).toBeVisible();
    expect(screen.getByText("Дифф (ожидалось / получено)")).toBeVisible();
    app.dispose();
  });
});
