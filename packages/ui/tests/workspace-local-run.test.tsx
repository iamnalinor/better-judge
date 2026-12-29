import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { languageId, problemId, type Runner, type RunReport } from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";
import { reactRouterAdapter } from "@better-judge/ui/react-router";
import { ProblemWorkspace } from "@better-judge/ui/screens";

import { en } from "../src/english.ts";
import { type Messages, MessagesContext, ru } from "../src/i18n/messages.ts";
import { useIsWideViewport } from "../src/screens/workspace/use-workspace-state.ts";
import { WorkspacePanes } from "../src/screens/workspace/workspace-layout.tsx";
import {
  createMockProvider,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
} from "./support/mock-provider.ts";
import { renderedToasts } from "./support/toasts.ts";

const adapter = reactRouterAdapter("/ejudge");

const mountWorkspace = async (runner?: Runner, sampleCount = 1) => {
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
    samples: Array.from({ length: sampleCount }, () => ({ input: "2 3\n", expected: "5\n" })),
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

  const tree = (messages: Messages) => (
    <MessagesContext value={messages}>
      <ContestAppProvider app={app} router={adapter}>
        <MemoryRouter initialEntries={["/ejudge/contests/2401/problem/1"]}>
          <ProblemWorkspace contestId={TEST_CONTEST_REF.contestId} problemId="1" />
        </MemoryRouter>
      </ContestAppProvider>
    </MessagesContext>
  );
  const view = render(tree(ru));
  return {
    app,
    switchTo: (messages: Messages) => {
      view.rerender(tree(messages));
    },
  };
};

describe("workspace shared LocalRunPanel integration", () => {
  beforeEach(() => {
    localStorage.clear();
  });
  it("keeps sample preview and custom input available when no runner is provided", async () => {
    const user = userEvent.setup();
    const { app } = await mountWorkspace();

    expect(await screen.findByRole("tab", { name: "Тесты 1", selected: true })).toBeVisible();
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
    await user.click(screen.getByRole("button", { name: "Удалить Тест 2" }));
    expect(screen.queryByRole("button", { name: "Тест 2" })).toBeNull();
    fireEvent.keyDown(document.body, { code: "KeyZ", key: "z", ctrlKey: true });
    expect(screen.getByRole("button", { name: "Тест 2" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("textbox", { name: "Ввод" })).toHaveValue("10 20");
    app.dispose();
  });

  it("opens a new test before running and only checks a non-empty expected field", async () => {
    const user = userEvent.setup();
    const run = vi.fn<Runner["run"]>(() =>
      Promise.resolve({ kind: "executed", approximate: false, tests: [] }),
    );
    const { app } = await mountWorkspace({ families: ["c"], run }, 0);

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

  it("opens the selected test even when an earlier test fails and keeps a result selection on rerun", async () => {
    const user = userEvent.setup();
    const report: RunReport = {
      kind: "executed",
      approximate: false,
      tests: [
        { id: "sample-1", expected: "5", stdout: "0", stderr: "", verdict: "WA" },
        { id: "sample-2", expected: "5", stdout: "5", stderr: "", verdict: "OK" },
        { id: "sample-3", expected: "5", stdout: "5", stderr: "", verdict: "OK" },
      ],
    };
    const { app } = await mountWorkspace(
      { families: ["c"], run: () => Promise.resolve(report) },
      3,
    );
    await user.click(await screen.findByRole("button", { name: "Тест 2" }));
    const launch = screen.getByRole("button", { name: "Запустить" });
    await user.click(launch);
    expect(await screen.findByRole("button", { name: "Тест 2", pressed: true })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Тест 3" }));
    await user.click(launch);
    expect(await screen.findByRole("button", { name: "Тест 3", pressed: true })).toBeVisible();
    app.dispose();
  });

  it("compares output before an expected crash and preserves the checkbox when clearing output", async () => {
    const user = userEvent.setup();
    const run = vi.fn<Runner["run"]>(() =>
      Promise.resolve<RunReport>({
        kind: "executed",
        approximate: false,
        tests: [
          { id: "sample-1", expected: "5", stdout: "5", stderr: "", verdict: "OK" },
          {
            id: "custom-1",
            expectCrash: true,
            crashed: true,
            expected: "saved",
            stdout: "42",
            stderr: "exit 1",
            verdict: "WA",
          },
        ],
      }),
    );
    const { app } = await mountWorkspace({ families: ["c"], run });
    const checkbox = { name: "Должен упасть" };
    await screen.findByRole("button", { name: "Тест 1" });
    expect(screen.queryByRole("checkbox", checkbox)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Добавить тест" }));
    const field = { name: "Ожидаемый вывод" };
    await user.type(screen.getByRole("textbox", field), "saved");
    await user.click(screen.getByRole("checkbox", checkbox));
    const expected = screen.getByRole("textbox", field);
    expect(expected).toHaveValue("saved");
    expect(screen.queryByText("Ожидается ошибка выполнения (RT)")).toBeNull();
    await user.clear(expected);
    expect(screen.getByRole("checkbox", checkbox)).toBeChecked();
    await user.type(expected, "saved");
    await user.click(screen.getByRole("button", { name: "Запустить" }));
    expect(run.mock.calls[0]?.[0].tests[1]).toEqual({
      id: "custom-1",
      input: "",
      expected: "saved",
      expectCrash: true,
    });
    expect(await screen.findByText("Программа упала, но вывод не совпал")).toBeVisible();
    expect(screen.getByText("Ошибка")).toBeVisible();
    await user.click(screen.getByRole("checkbox", { name: "Показать дифф" }));
    expect(screen.getByText(/Дифф вывода/u)).toBeVisible();
    await user.click(screen.getByRole("tab", { name: "Тесты 2" }));
    await user.click(screen.getByRole("checkbox", checkbox));
    expect(screen.getByRole("textbox", field)).toHaveValue("saved");
    app.dispose();
  });

  it("keeps one moving indicator until the first test and shows actual test progress", async () => {
    const deferred = Promise.withResolvers<RunReport>();
    const run = vi.fn<Runner["run"]>(() => deferred.promise);
    const { app } = await mountWorkspace({ families: ["c"], run }, 3);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Запустить" }));
    const notify = run.mock.calls[0]?.[0].onProgress;
    const progress = screen.getByRole("progressbar", { name: "Ход локального запуска" });
    const movingFill = document.querySelector(".bj-workspace-run-fill-moving");
    expect(movingFill).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent(/^Запуск$/u);
    expect(progress).not.toHaveAttribute("value");

    act(() => {
      notify?.({ phase: "compile" });
    });
    expect(screen.getByRole("status")).toHaveTextContent(/^Запуск$/u);
    expect(screen.queryByText("Компиляция")).not.toBeInTheDocument();
    expect(document.querySelector(".bj-workspace-run-fill-moving")).toBe(movingFill);
    expect(progress).not.toHaveAttribute("value");

    for (const index of [1, 2, 3]) {
      act(() => {
        notify?.({ phase: "test", index, total: 3 });
      });
      expect(screen.getByText(`Тест ${String(index)} из 3`)).toBeVisible();
      expect(progress).toHaveAttribute("max", "3");
      expect(progress).toHaveAttribute("value", String(index - 1));
    }

    await act(async () => {
      deferred.resolve({ kind: "executed", approximate: false, tests: [] });
      await deferred.promise;
    });
    expect(screen.queryByRole("progressbar")).toBeNull();
    app.dispose();
  });

  it("names the toolchain download, its start and a long compilation", async () => {
    const deferred = Promise.withResolvers<RunReport>();
    const run = vi.fn<Runner["run"]>(() => deferred.promise);
    const { app } = await mountWorkspace({ families: ["c"], run }, 1);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Запустить" }));
    const notify = run.mock.calls[0]?.[0].onProgress;
    act(() => {
      notify?.({ phase: "download", loadedBytes: 0 });
    });
    expect(screen.getByRole("status")).toHaveTextContent(/^Загрузка среды запуска$/u);
    act(() => {
      notify?.({ phase: "download", loadedBytes: 12.4 * 1024 * 1024 });
    });
    // The label counts megabytes; a screen reader hears only the phase, once.
    expect(screen.getByText("Загрузка среды запуска: 12,4 МБ")).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent(/^Загрузка среды запуска$/u);
    act(() => {
      notify?.({ phase: "start" });
    });
    expect(screen.getByRole("status")).toHaveTextContent("Подготовка среды запуска");
    vi.useFakeTimers();
    try {
      act(() => {
        notify?.({ phase: "compile" });
      });
      expect(screen.getByRole("status")).toHaveTextContent("Запуск");
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(screen.getByRole("status")).toHaveTextContent("Компиляция");
      act(() => {
        notify?.({ phase: "test", index: 1, total: 11 });
      });
      expect(screen.getByText("Тест 1 из 11")).toBeVisible();
      act(() => {
        notify?.({ phase: "test", index: 2, total: 11 });
      });
      expect(screen.getByRole("status")).toHaveTextContent(/^Проверка на 11 тестах$/u);
    } finally {
      vi.useRealTimers();
    }
    await act(async () => {
      deferred.resolve({ kind: "executed", approximate: false, tests: [] });
      await deferred.promise;
    });
    app.dispose();
  });

  it("stops the current local run and starts another without touching submission", async () => {
    const first = Promise.withResolvers<RunReport>();
    const second = Promise.withResolvers<RunReport>();
    const run = vi
      .fn<Runner["run"]>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const { app } = await mountWorkspace({ families: ["c"], run });
    const user = userEvent.setup();
    const runButton = await screen.findByRole("button", { name: "Запустить" });
    const submit = screen.getByRole("button", { name: "Отправить" });
    const wasSubmitEnabled = !submit.hasAttribute("disabled");
    await user.click(runButton);
    const stop = screen.getByRole("button", { name: "Остановить" });
    expect(stop).toBeEnabled();
    expect(!submit.hasAttribute("disabled")).toBe(wasSubmitEnabled);

    await user.click(stop);
    expect(run.mock.calls[0]?.[1]?.aborted).toBe(true);
    const output = screen.getByRole("tabpanel", { name: "Вывод запуска" });
    expect(within(output).getByRole("status")).toHaveTextContent(/^Запуск остановлен$/u);
    expect(within(output).queryByRole("progressbar")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Запустить" }));
    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls[1]?.[1]?.aborted).toBe(false);
    expect(within(output).getByRole("status")).toHaveTextContent(/^Запуск$/u);
    expect(within(output).getByRole("progressbar")).toBeVisible();
    await act(async () => {
      first.resolve({ kind: "executed", approximate: false, tests: [] });
      await first.promise;
    });
    expect(screen.getByRole("button", { name: "Остановить" })).toBeVisible();
    await act(async () => {
      second.reject(new Error("fixture error"));
      await expect(second.promise).rejects.toThrow("fixture error");
    });
    expect(screen.getByText("fixture error")).toBeVisible();
    expect(screen.getByRole("button", { name: "Запустить" })).toBeEnabled();
    app.dispose();
  });

  it("keeps pending work on same-user session refresh and aborts when the user changes", async () => {
    const deferred = Promise.withResolvers<RunReport>();
    const run = vi.fn<Runner["run"]>(() => deferred.promise);
    const { app } = await mountWorkspace({ families: ["c"], run });
    const button = await screen.findByRole("button", { name: "Запустить" });
    fireEvent.click(button);
    const session = app.getSession(TEST_CONTEST_REF);
    if (session === undefined) {
      throw new Error("Missing test session");
    }
    act(() => {
      app.setSession({ ...session });
    });
    expect(run.mock.lastCall?.[1]?.aborted).toBe(false);
    act(() => {
      app.setSession({ ...session, user: { ...session.user, id: "other-user" } });
    });
    expect(run.mock.lastCall?.[1]?.aborted).toBe(true);
    expect(button).toBeEnabled();
    await act(async () => {
      deferred.resolve({
        kind: "compileError",
        compilerLog: "stale diagnostic",
        approximate: false,
      });
      await deferred.promise;
    });
    expect(screen.queryByText("stale diagnostic")).toBeNull();
    app.dispose();
  });

  it("runs on the shortcut from anywhere on the page, not only in the editor", async () => {
    const run = vi.fn<Runner["run"]>(() =>
      Promise.resolve({
        kind: "executed",
        approximate: false,
        tests: [{ id: "sample-1", verdict: "OK", stdout: "5\n", expected: "5", stderr: "" }],
      }),
    );
    const { app } = await mountWorkspace({ families: ["c"], run });
    await screen.findByRole("button", { name: "Запустить" });
    fireEvent.keyDown(document.body, { ctrlKey: true, key: "Enter" });
    await vi.waitFor(() => {
      expect(run).toHaveBeenCalledOnce();
    });
    app.dispose();
  });

  it("keeps the shortcut from the editor, which would insert an empty line", async () => {
    const { app } = await mountWorkspace({
      families: ["c"],
      run: () => Promise.resolve({ kind: "executed", approximate: false, tests: [] }),
    });
    await screen.findByRole("button", { name: "Запустить" });
    const editor = screen.getByRole("textbox", { name: "Редактор кода" });
    const onKeyDown = vi.fn();
    editor.addEventListener("keydown", onKeyDown);
    fireEvent.keyDown(editor, { ctrlKey: true, key: "Enter" });
    fireEvent.keyDown(editor, { ctrlKey: true, key: "Enter", shiftKey: true });
    expect(onKeyDown).not.toHaveBeenCalled();
    fireEvent.keyDown(editor, { key: "Enter" });
    fireEvent.keyDown(editor, { ctrlKey: true, altKey: true, key: "Enter" });
    fireEvent.keyDown(editor, { ctrlKey: true, metaKey: true, key: "Enter" });
    expect(onKeyDown).toHaveBeenCalledTimes(3);
    app.dispose();
  });

  it("keeps a running solution and its result through a failed status refresh and retry", async () => {
    const user = userEvent.setup();
    const deferred = Promise.withResolvers<RunReport>();
    const run = vi.fn<Runner["run"]>(() => deferred.promise);
    const { app } = await mountWorkspace({ families: ["c"], run });
    await user.click(await screen.findByRole("button", { name: "Запустить" }));
    const editor = screen.getByRole("textbox", { name: "Редактор кода" });
    const output = screen.getByRole("tabpanel", { name: "Вывод запуска" });
    const session = app.getSession(TEST_CONTEST_REF);
    if (session === undefined) {
      throw new Error("Missing session");
    }
    const status = vi.spyOn(session, "status").mockRejectedValueOnce(new Error("HTTP 503"));
    await act(async () => {
      await app.queryClient.invalidateQueries({
        predicate: ({ queryKey }) => queryKey.at(-1) === "status",
      });
    });
    expect(await screen.findByText("Error: HTTP 503")).toBeVisible();
    expect(run.mock.calls[0]?.[1]?.aborted).toBe(false);
    expect(screen.getByRole("textbox", { name: "Редактор кода" })).toBe(editor);
    deferred.resolve({
      kind: "executed",
      approximate: false,
      tests: [{ id: "sample-1", verdict: "WA", stdout: "4", expected: "5", stderr: "" }],
    });
    expect(await within(output).findByText("4")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Повторить" }));
    await waitFor(() => {
      expect(screen.queryByText("Error: HTTP 503")).toBeNull();
    });
    expect(status).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("textbox", { name: "Редактор кода" })).toBe(editor);
    expect(within(output).getByText("4")).toBeVisible();
    app.dispose();
  });

  it("says that new compiler arguments stopped the running solution", async () => {
    const user = userEvent.setup();
    const run = vi.fn<Runner["run"]>(() => Promise.withResolvers<RunReport>().promise);
    const { app } = await mountWorkspace({ families: ["c"], run });
    const saveArguments = async () => {
      await user.click(screen.getByRole("button", { name: /^Язык:/u }));
      await user.click(await screen.findByRole("button", { name: /^Аргументы компилятора:/u }));
      const field = await screen.findByRole("textbox", { name: "Аргументы компилятора" });
      await user.clear(field);
      await user.type(field, "-O2");
      await user.click(screen.getByRole("button", { name: "Сохранить" }));
    };
    const notes = () => renderedToasts(app.toasts).map(({ title }) => title);
    await user.click(await screen.findByRole("button", { name: "Запустить" }));
    await saveArguments();
    expect(run.mock.calls[0]?.[1]?.aborted).toBe(true);
    expect(notes()).toEqual(["Запуск остановлен"]);
    await user.click(screen.getByRole("button", { name: "Запустить" }));
    await saveArguments();
    expect(run.mock.calls[1]?.[1]?.aborted).toBe(false);
    expect(notes()).toEqual(["Запуск остановлен"]);
    app.dispose();
  });

  it("keeps the result when the window becomes narrow and wide again", async () => {
    let isWide = true;
    const listeners = new Set<() => void>();
    vi.stubGlobal("matchMedia", (query: string) => ({
      addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      get matches() {
        return isWide && query === "(min-width: 1024px)";
      },
      media: query,
      removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
    }));
    const resize = (willBeWide: boolean): void => {
      act(() => {
        isWide = willBeWide;
        for (const listener of listeners) {
          listener();
        }
      });
    };
    const user = userEvent.setup();
    const deferred = Promise.withResolvers<RunReport>();
    const run = vi.fn<Runner["run"]>(() => deferred.promise);
    const { app } = await mountWorkspace({ families: ["c"], run });
    await user.click(await screen.findByRole("button", { name: "Запустить" }));
    const output = screen.getByRole("tabpanel", { name: "Вывод запуска" });
    const editor = screen.getByRole("textbox", { name: "Редактор кода" });
    const statement = await screen.findByText("Sum two numbers");
    resize(false);
    expect(run.mock.calls[0]?.[1]?.aborted).toBe(false);
    expect(screen.getByRole("button", { name: "Остановить" })).toBeVisible();
    deferred.resolve({
      kind: "executed",
      approximate: false,
      tests: [{ id: "sample-1", verdict: "WA", stdout: "4\n", expected: "5\n", stderr: "" }],
    });
    expect(await within(output).findByText("4")).toBeVisible();
    for (const hasWideWindow of [false, true]) {
      resize(hasWideWindow);
      expect(screen.getByRole("textbox", { name: "Редактор кода" })).toBe(editor);
      expect(screen.getByText("Sum two numbers")).toBe(statement);
      expect(
        screen.getByRole("button", { name: "Запустить" }).closest("[data-dock]") === null,
      ).toBe(hasWideWindow);
      expect(screen.getByRole("tabpanel", { name: "Вывод запуска" })).toBe(output);
      expect(within(output).getByText("4")).toBeVisible();
    }
    app.dispose();
  });

  it.each([false, true])("disables repeat runs and shows the verdict (wide: %s)", async (wide) => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      addEventListener: () => undefined,
      matches: wide && query === "(min-width: 1024px)",
      media: query,
      removeEventListener: () => undefined,
    }));
    const user = userEvent.setup();
    const deferred = Promise.withResolvers<RunReport>();
    const run = vi.fn<Runner["run"]>(() => deferred.promise);
    const { app } = await mountWorkspace({ families: ["c"], run });
    const button = await screen.findByRole("button", { name: "Запустить" });
    expect(button.closest("[data-dock]") === null).toBe(wide);
    await user.click(button);
    expect(screen.getByRole("button", { name: "Остановить" })).toBe(button);
    expect(button).toBeEnabled();
    expect(button.querySelector(":scope svg rect")).not.toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(/^Запуск$/u);
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Редактор кода" }), {
      ctrlKey: true,
      key: "Enter",
    });
    expect(run).toHaveBeenCalledOnce();
    deferred.resolve({
      kind: "executed",
      approximate: false,
      tests: [{ id: "sample-1", verdict: "OK", stdout: "5\r\n", expected: "5", stderr: "" }],
    });
    const output = screen.getByRole("tabpanel", { name: "Вывод запуска" });
    expect(await within(output).findByText("OK")).toBeVisible();
    expect(screen.getByRole("button", { name: "Запустить" })).toBe(button);
    expect(button).toBeEnabled();
    expect(output.querySelector(".bj-tone-bad, .bj-tone-bad-text")).toBeNull();
    expect(within(output).getAllByText("5")).toHaveLength(2);
    run.mockResolvedValueOnce({
      kind: "executed",
      approximate: false,
      tests: [{ id: "sample-1", verdict: "WA", stdout: "4\n", expected: "5\n", stderr: "" }],
    });
    await user.click(button);
    expect(await within(output).findByText("Пройдено 0 из 1 теста")).toBeVisible();
    expect(within(output).getByText("4").parentElement).toHaveClass("bj-tone-bad-text");
    app.dispose();
  });
});

it.each([0, 3])("numbers custom tests consistently after %i examples", async (count) => {
  localStorage.clear();
  const user = userEvent.setup();
  const { app } = await mountWorkspace(
    {
      families: ["c"],
      run: ({ tests }) =>
        Promise.resolve({
          kind: "executed",
          approximate: false,
          tests: tests.map(({ id }) => ({
            id,
            verdict: "OK" as const,
            expected: "5",
            stdout: "5",
            stderr: "",
          })),
        }),
    },
    count,
  );
  await user.click(await screen.findByRole("button", { name: "Добавить тест" }));
  const name = `Тест ${String(count + 1)}`;
  expect(screen.getByRole("button", { name })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Запустить" }));
  const output = screen.getByRole("tabpanel", { name: "Вывод запуска" });
  expect(await within(output).findByText(name)).toBeVisible();
  app.dispose();
});

it("renders the workspace on a server without a DOM", () => {
  vi.stubGlobal("document", undefined);
  vi.stubGlobal("matchMedia", undefined);
  try {
    const html = renderToString(
      <WorkspacePanes
        bottomCard="Run panel"
        editorCard="Editor"
        isWide
        onPickProblem={vi.fn()}
        problems={[]}
        renderStatement={() => "Statement"}
        sidebar={{
          results: new Map(),
          unavailable: new Set(),
          isPending: false,
          isActivePending: false,
          areRunsUnavailable: false,
          failure: undefined,
        }}
      />,
    );
    expect(html).toContain("Run panel");
  } finally {
    vi.unstubAllGlobals();
  }
});
const mockWidth = (initial: number) => {
  let width = initial;
  const listeners = new Set<() => void>();
  const observed = new Set<Element>();
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return width >= (query === "(min-width: 1024px)" ? 1024 : 1280);
    },
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      readonly targets = new Set<Element>();
      readonly resize: () => void;
      constructor(resize: () => void) {
        this.resize = resize;
      }
      observe(element: Element) {
        this.targets.add(element);
        observed.add(element);
        listeners.add(this.resize);
      }
      disconnect() {
        for (const target of this.targets) {
          observed.delete(target);
        }
        listeners.delete(this.resize);
      }
    },
  );
  const spy = vi.spyOn(Element.prototype, "clientWidth", "get").mockImplementation(() => width);
  return {
    observed,
    restore: () => {
      spy.mockRestore();
      vi.unstubAllGlobals();
    },
    resize: (next: number) => {
      act(() => {
        width = next;
        for (const listener of listeners) {
          listener();
        }
      });
    },
  };
};

it("reserves editor space without overwriting the preferred width", async () => {
  const viewport = mockWidth(1440);
  localStorage.setItem("bj:workspace-split", JSON.stringify({ listW: 480 }));
  try {
    const { app } = await mountWorkspace();
    await screen.findByRole("button", { name: "Отправить" });
    fireEvent.click(screen.getByRole("button", { name: "Свернуть список задач" }));
    fireEvent.click(screen.getByRole("button", { name: "Развернуть список задач" }));
    const list = () => screen.getByRole("separator", { name: "Изменить ширину списка задач" });
    const checkDesktop = (width: number, size: string) => {
      viewport.resize(width);
      expect(screen.getByRole("button", { name: "Отправить" })).toBeVisible();
      expect(list()).toHaveAttribute("aria-valuemax", size);
      expect(list()).toHaveAttribute("aria-valuenow", size);
    };
    checkDesktop(1024, "352");
    viewport.resize(1023);
    expect(screen.getByRole("button", { name: "Отправить" })).toBeVisible();
    checkDesktop(1024, "352");
    checkDesktop(1440, "480");
    fireEvent.click(screen.getByRole("button", { name: "Свернуть список задач" }));
    viewport.resize(1024);
    expect(screen.getByRole("separator", { name: "Изменить ширину условия" })).toHaveAttribute(
      "aria-valuemax",
      "578",
    );
    app.dispose();
  } finally {
    viewport.restore();
    localStorage.clear();
  }
});

it("observes only desktop geometry and respects an explicit list choice", async () => {
  const viewport = mockWidth(800);
  try {
    const { app } = await mountWorkspace();
    await screen.findByRole("button", { name: "Отправить" });
    const main = screen.getByRole("main");
    expect(viewport.observed.has(main)).toBe(false);
    viewport.resize(1400);
    expect(viewport.observed.has(main)).toBe(true);
    const toggle = screen.getByRole("button", { name: "Свернуть список задач" });
    toggle.focus();
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: "Развернуть список задач" })).toHaveFocus();
    viewport.resize(800);
    expect(viewport.observed.has(main)).toBe(false);
    viewport.resize(1400);
    expect(screen.getByRole("button", { name: "Развернуть список задач" })).toBeVisible();
    app.dispose();
  } finally {
    viewport.restore();
  }
});

it.each([390, 1400])(
  "hydrates the default workspace before applying the %i px layout",
  async (width) => {
    const Layout = () => (
      <WorkspacePanes
        bottomCard="Run panel"
        editorCard="Editor"
        isWide={useIsWideViewport()}
        onPickProblem={vi.fn()}
        problems={[]}
        renderStatement={String}
        sidebar={{
          results: new Map(),
          unavailable: new Set(),
          isPending: false,
          isActivePending: false,
          areRunsUnavailable: false,
          failure: undefined,
        }}
      />
    );
    const container = document.createElement("div");
    const onRecoverableError = vi.fn();
    const storage = globalThis.localStorage;
    try {
      vi.stubGlobal("localStorage", undefined);
      vi.stubGlobal("matchMedia", undefined);
      container.innerHTML = renderToString(<Layout />);
      vi.stubGlobal("localStorage", storage);
      storage.setItem("bj:workspace-split", JSON.stringify({ stmtW: 390 }));
      mockWidth(width);
      const root = await act(() => hydrateRoot(container, <Layout />, { onRecoverableError }));
      expect(onRecoverableError).not.toHaveBeenCalled();
      expect(container.textContent).toContain(width === 390 ? "undefined" : "390");
      act(() => {
        root.unmount();
      });
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      storage.clear();
    }
  },
);

it("leaves extra new-test modifiers to the focused control", async () => {
  const { app } = await mountWorkspace();
  const editor = await screen.findByRole("textbox", { name: "Редактор кода" });
  const shortcut = { code: "KeyN", ctrlKey: true, altKey: true };
  expect(fireEvent.keyDown(editor, { ...shortcut, shiftKey: true })).toBe(true);
  expect(fireEvent.keyDown(editor, { ...shortcut, metaKey: true })).toBe(true);
  expect(screen.queryByRole("button", { name: "Тест 2" })).toBeNull();
  expect(fireEvent.keyDown(editor, shortcut)).toBe(false);
  expect(await screen.findByRole("button", { name: "Тест 2" })).toBeVisible();
  app.dispose();
});

it("keeps keyboard focus on the equivalent workspace control when its location changes", async () => {
  const viewport = mockWidth(1440);
  try {
    const { app } = await mountWorkspace({
      families: ["c"],
      run: () => Promise.resolve({ kind: "executed", approximate: false, tests: [] }),
    });
    await screen.findByRole("button", { name: "Запустить" });
    const editor = screen.getByRole("textbox", { name: "Редактор кода" });
    for (const control of [
      () => screen.getByRole("button", { name: "Запустить" }),
      () => screen.getByLabelText("Загрузить файл"),
      () => screen.getByRole("button", { name: "Отправить" }),
      () => screen.getByRole("button", { name: /A\+B/u }),
      () => editor,
    ]) {
      control().focus();
      for (const width of [1024, 1023, 390, 1024, 1440]) {
        viewport.resize(width);
        expect(control()).toHaveFocus();
      }
    }
    app.dispose();
  } finally {
    viewport.restore();
  }
});

it("transfers the visible paragraph between scrollers unless the editor has focus", async () => {
  const viewport = mockWidth(1440);
  try {
    const { app } = await mountWorkspace();
    const paragraph = await screen.findByText("Sum two numbers");
    const pane = paragraph.closest('[role="tabpanel"]')?.firstElementChild;
    if (!(pane instanceof HTMLElement)) {
      throw new TypeError("Missing statement");
    }
    const isDesktop = () =>
      screen.queryByRole("separator", { name: "Изменить ширину условия" }) !== null;
    const scroll = vi.fn();
    vi.stubGlobal("scrollBy", scroll);
    const scrollPane = vi.fn();
    pane.scrollBy = scrollPane;
    pane.scrollTop = 500;
    vi.spyOn(pane, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(0, isDesktop() ? 100 : -500, 300, 1200),
    );
    vi.spyOn(paragraph, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(0, isDesktop() ? 90 : 240, 300, 50),
    );
    viewport.resize(390);
    expect(scroll).toHaveBeenCalledExactlyOnceWith(0, 250);
    pane.scrollTop = 0;
    vi.spyOn(paragraph, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(0, isDesktop() ? 590 : -10, 300, 50),
    );
    viewport.resize(1440);
    expect(scrollPane).toHaveBeenCalledExactlyOnceWith(0, 500);
    pane.scrollTop = 500;
    vi.spyOn(paragraph, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(0, isDesktop() ? 90 : 240, 300, 50),
    );
    for (const control of ["Отправить", "Добавить тест"]) {
      scroll.mockClear();
      screen.getByRole("button", { name: control }).focus();
      viewport.resize(390);
      expect(scroll).toHaveBeenCalledExactlyOnceWith(0, 250);
      expect(screen.getByRole("button", { name: control })).toHaveFocus();
      viewport.resize(1440);
    }
    scroll.mockClear();
    const editor = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Редактор кода" });
    editor.focus();
    editor.setSelectionRange(editor.value.length, editor.value.length);
    viewport.resize(390);
    expect(scroll).not.toHaveBeenCalled();
    expect(editor).toHaveFocus();
    expect(editor.selectionStart).toBe(editor.value.length);
    app.dispose();
  } finally {
    viewport.restore();
    vi.restoreAllMocks();
  }
});

it("keeps the workspace editor, unsent code, and contest identity while translating the controls", async () => {
  localStorage.clear();
  const { app, switchTo } = await mountWorkspace();
  const session = app.getSession(TEST_CONTEST_REF);
  const editor = await screen.findByRole("textbox", { name: "Редактор кода" });
  fireEvent.change(editor, { target: { value: "int answer = 42; // ответ" } });
  switchTo(en);
  expect(screen.getByRole("textbox", { name: "Code editor" })).toBe(editor);
  expect(editor).toHaveValue("int answer = 42; // ответ");
  expect(screen.getByRole("button", { name: "Submit" })).toBeVisible();
  expect(screen.getByText("Sum two numbers")).toBeInTheDocument();
  expect(app.getSession(TEST_CONTEST_REF)).toBe(session);
  switchTo(ru);
  expect(screen.getByRole("textbox", { name: "Редактор кода" })).toHaveValue(
    "int answer = 42; // ответ",
  );
  app.dispose();
});
