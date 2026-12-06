import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  type ContestSession,
  problemId,
  providerError,
  type RunDetails,
  runId,
  type TestData,
  type TestDataKind,
} from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";
import { ProblemWorkspace, RunDetailView } from "@better-judge/ui/screens";

import {
  createMockProvider,
  createMockRouter,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
} from "./support/mock-provider.ts";

const EXPAND_LABEL = "Показать полный вывод";

const mockWorkspaceRunLocation = () => ({
  pathname: "/ejudge/2401/problems/1",
  search: "?tab=runs&run=1",
  hash: "",
});

type ExtraTest = {
  readonly number: number;
  readonly comment?: string;
  readonly data?: Readonly<Partial<Record<TestDataKind, TestData>>>;
};

const renderRun = (
  data: Readonly<Partial<Record<TestDataKind, TestData>>>,
  runTest?: NonNullable<ContestSession["runTest"]>,
  extraTests: readonly ExtraTest[] = [],
) => {
  const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
  const result: RunDetails = {
    id: runId("1"),
    problemId: problemId("1"),
    submittedAt: 0,
    verdict: { kind: "WA" },
    protocolDepth: "testData",
    tests: [
      { number: 1, verdict: { kind: "WA" }, data },
      ...extraTests.map((item) => ({
        number: item.number,
        verdict: { kind: "WA" } as const,
        ...(item.comment !== undefined && { comment: item.comment }),
        ...(item.data !== undefined && { data: item.data }),
      })),
    ],
  };
  const session: ContestSession = {
    ...createMockSession(),
    protocolDepth: "testData",
    run: () => Promise.resolve(result),
    ...(runTest !== undefined && { runTest }),
  };
  app.setSession(session);

  const view = render(
    <ContestAppProvider app={app} router={createMockRouter()}>
      <RunDetailView contestId={TEST_CONTEST_REF.contestId} runId="1" />
    </ContestAppProvider>,
  );
  return { ...view, app, result, session, dispose: app.dispose };
};

describe("run test streams", () => {
  it("shows a compact truncated preview on the workspace without fetching, then expands on the full page", async () => {
    const user = userEvent.setup();
    const encoder = new TextEncoder();
    const fullAnswer = "42\nexpected line 2";
    const fullOutput = "42\nactual line 2";
    const runDetails: RunDetails = {
      id: runId("1"),
      problemId: problemId("1"),
      submittedAt: 1000,
      verdict: { kind: "WA" },
      failedTest: 1,
      protocolDepth: "testData",
      tests: [
        {
          number: 1,
          verdict: { kind: "WA" },
          data: {
            input: { sizeBytes: 4, preview: "1 2\n" },
            answer: { sizeBytes: encoder.encode(fullAnswer).byteLength, preview: "42\nexp" },
            output: { sizeBytes: encoder.encode(fullOutput).byteLength, preview: "42\nact" },
          },
        },
      ],
    };
    const load = vi
      .fn<NonNullable<ContestSession["runTest"]>>()
      .mockImplementation((_id, _test, kind) =>
        Promise.resolve(encoder.encode(kind === "answer" ? fullAnswer : fullOutput)),
      );
    const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
    const baseSession = createMockSession();
    const status = await baseSession.status();
    const details = await baseSession.problem(problemId("1"));
    app.setSession({
      ...baseSession,
      protocolDepth: "testData",
      status: () => Promise.resolve({ ...status, problems: [details] }),
      problem: () => Promise.resolve(details),
      runs: () =>
        Promise.resolve([
          {
            id: runDetails.id,
            problemId: runDetails.problemId,
            submittedAt: runDetails.submittedAt,
            verdict: runDetails.verdict,
          },
        ]),
      run: () => Promise.resolve(runDetails),
      runTest: load,
    });
    const baseRouter = createMockRouter("/ejudge");
    const router = {
      ...baseRouter,
      useLocation: mockWorkspaceRunLocation,
    };

    const workspace = render(
      <ContestAppProvider app={app} router={router}>
        <ProblemWorkspace contestId={TEST_CONTEST_REF.contestId} problemId="1" />
      </ContestAppProvider>,
    );

    expect(await screen.findByText("Вывод обрезан на 6 Б")).toBeVisible();
    const fullLink = screen.getByRole("link", { name: "Страница посылки" });
    expect(fullLink).toHaveAttribute("href", "/ejudge/2401/runs/1");
    expect(screen.queryByRole("button", { name: EXPAND_LABEL })).not.toBeInTheDocument();
    expect(load).not.toHaveBeenCalled();
    workspace.unmount();

    const fullPage = render(
      <ContestAppProvider app={app} router={baseRouter}>
        <RunDetailView contestId={TEST_CONTEST_REF.contestId} runId="1" />
      </ContestAppProvider>,
    );

    expect(await screen.findByText("Вывод обрезан на 6 Б")).toBeVisible();
    expect(fullPage.container.querySelector(":scope .bj-tone-bad")).toBeNull();
    await user.click(screen.getByRole("button", { name: EXPAND_LABEL }));
    expect(await screen.findByText("actual line 2")).toBeVisible();
    expect(fullPage.container.querySelector(":scope .bj-tone-bad")).toBeTruthy();
    expect(screen.queryByText(/Вывод обрезан/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: EXPAND_LABEL })).not.toBeInTheDocument();
    expect(load.mock.calls.map((call) => call[2])).toEqual(["output", "answer"]);
    app.dispose();
  });

  it.each([
    { output: "полный вывод", result: "полный вывод", tone: false },
    { output: "", result: "Нет вывода", tone: true },
  ])(
    "shows an incomplete preview, then compares a complete stream with output '$output'",
    async ({ output, result, tone }) => {
      const user = userEvent.setup();
      const encoder = new TextEncoder();
      const load = vi
        .fn<NonNullable<ContestSession["runTest"]>>()
        .mockImplementation((_id, _test, kind) =>
          Promise.resolve(encoder.encode(kind === "answer" ? "полный вывод" : output)),
        );
      const { container, dispose } = renderRun(
        {
          answer: { sizeBytes: encoder.encode("полный вывод").length, preview: "полный" },
          output: { sizeBytes: encoder.encode("полный вывод").length, preview: "полн" },
        },
        load,
      );
      expect(await screen.findByText("полн")).toBeVisible();
      expect(screen.getByText(/Вывод обрезан на/)).toBeVisible();
      expect(container.querySelector(":scope .bj-tone-bad-text")).toBeNull();

      await user.click(screen.getByRole("button", { name: EXPAND_LABEL }));
      expect(await screen.findAllByText(result)).not.toHaveLength(0);
      expect(container.querySelector(":scope .bj-tone-bad-text") !== null).toBe(tone);
      expect(screen.queryByRole("button", { name: EXPAND_LABEL })).not.toBeInTheDocument();
      expect(load).toHaveBeenCalledTimes(2);
      dispose();
    },
  );

  it("does not re-fetch already loaded streams when switching between tests", async () => {
    const user = userEvent.setup();
    const encoder = new TextEncoder();
    const load = vi
      .fn<NonNullable<ContestSession["runTest"]>>()
      .mockResolvedValue(encoder.encode("полный текст"));
    const { dispose } = renderRun({ output: { sizeBytes: 50, preview: "фрагм" } }, load, [
      { number: 2, comment: "Второй тест" },
    ]);

    await user.click(await screen.findByRole("button", { name: EXPAND_LABEL }));
    expect(await screen.findByText("полный текст")).toBeVisible();
    expect(load).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: /^2/u }));
    expect(screen.getByText("Второй тест")).toBeVisible();
    await user.click(screen.getByRole("button", { name: /^1/u }));
    expect(screen.getByText("полный текст")).toBeVisible();
    expect(screen.queryByRole("button", { name: EXPAND_LABEL })).not.toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);
    dispose();
  });

  it("uses byte size to recognize complete UTF-8 output at the 4096-byte boundary and an empty stream", async () => {
    const answer = "я".repeat(2048);
    const load = vi.fn<NonNullable<ContestSession["runTest"]>>();
    const { container, dispose } = renderRun(
      {
        answer: { sizeBytes: 4096, preview: answer },
        output: { sizeBytes: 0 },
      },
      load,
    );
    expect(await screen.findByText(answer)).toBeVisible();
    expect(container.querySelector(":scope .bj-tone-bad-text")).toHaveTextContent("Нет вывода");
    expect(screen.queryByText(/Вывод обрезан/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: EXPAND_LABEL })).not.toBeInTheDocument();
    expect(load).not.toHaveBeenCalled();
    dispose();
  });

  it("distinguishes metadata-only, unknown preview, binary, and tooLarge without calling runTest for disallowed kinds", async () => {
    const user = userEvent.setup();
    const load = vi
      .fn<NonNullable<ContestSession["runTest"]>>()
      .mockResolvedValue(new TextEncoder().encode("готово"));
    const { container, dispose } = renderRun(
      {
        output: { sizeBytes: 12 },
        input: { binary: true },
        checker: { sizeBytes: 100_000, tooLarge: true },
        answer: { preview: "готов" },
      },
      load,
    );
    expect(await screen.findByText("Ожидается: полнота текста неизвестна")).toBeVisible();
    expect(screen.getByText("Получено: доступны только сведения о файле")).toBeVisible();
    expect(screen.getByText("Ввод: бинарный файл")).toBeVisible();
    expect(screen.getByText("Чекер: файл слишком большой для просмотра")).toBeVisible();
    expect(screen.queryByText(/Вывод обрезан/)).not.toBeInTheDocument();
    expect(container.querySelector(":scope .bj-tone-bad-text")).toBeNull();

    await user.click(screen.getByRole("button", { name: EXPAND_LABEL }));
    expect(await screen.findAllByText("готово")).toHaveLength(2);
    expect(load.mock.calls.map((call) => call[2])).toEqual(["output", "answer"]);
    dispose();
  });

  it("shows no-permission state without a load action when session.runTest is absent", async () => {
    const { dispose } = renderRun({
      output: { sizeBytes: 200, preview: "начало" },
      answer: { sizeBytes: 200, preview: "эталон" },
    });
    expect(await screen.findByText(/Вывод обрезан на/)).toBeVisible();
    expect(screen.getByText("Полные данные теста недоступны для текущей сессии")).toBeVisible();
    expect(screen.queryByRole("button", { name: EXPAND_LABEL })).not.toBeInTheDocument();
    dispose();
  });

  it("does not offer streams from another test with no confirmed file metadata in a mixed report", async () => {
    const user = userEvent.setup();
    const load = vi.fn<NonNullable<ContestSession["runTest"]>>();
    const { dispose } = renderRun({ output: { sizeBytes: 120 } }, load, [
      { number: 2, comment: "Второй тест" },
    ]);
    expect(await screen.findByRole("button", { name: EXPAND_LABEL })).toBeVisible();
    await user.click(screen.getByRole("button", { name: /^2/u }));
    expect(screen.getByText("Второй тест")).toBeVisible();
    expect(screen.queryByRole("button", { name: EXPAND_LABEL })).not.toBeInTheDocument();
    expect(load).not.toHaveBeenCalled();
    dispose();
  });

  it.each(["forbidden", "notFound"] as const)(
    "clears stale data for a %s stream while preserving successful streams and other tests",
    async (kind) => {
      const user = userEvent.setup();
      const load = vi
        .fn<NonNullable<ContestSession["runTest"]>>()
        .mockImplementation((_id, testNum, stream) => {
          if (testNum === 2) {
            return Promise.resolve(new TextEncoder().encode("разрешённый тест 2"));
          }
          return stream === "output"
            ? Promise.reject(providerError({ kind, retryable: false }, undefined))
            : Promise.resolve(new TextEncoder().encode("полный эталон"));
        });
      const { dispose } = renderRun(
        {
          output: { sizeBytes: 120, preview: "устаревший фрагмент" },
          answer: { sizeBytes: 50 },
          input: { sizeBytes: 1000, tooLarge: true },
        },
        load,
        [{ number: 2, data: { output: { sizeBytes: 40, preview: "тест2" } } }],
      );

      await user.click(await screen.findByRole("button", { name: /^2/u }));
      await user.click(screen.getByRole("button", { name: EXPAND_LABEL }));
      expect(await screen.findByText("разрешённый тест 2")).toBeVisible();

      await user.click(screen.getByRole("button", { name: /^1/u }));
      expect(screen.getByText("устаревший фрагмент")).toBeVisible();
      await user.click(screen.getByRole("button", { name: EXPAND_LABEL }));
      expect(await screen.findByText("полный эталон")).toBeVisible();
      expect(screen.getByRole("alert")).toHaveTextContent("Не удалось загрузить данные теста");
      expect(screen.queryByText("устаревший фрагмент")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: EXPAND_LABEL })).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /^2/u }));
      expect(screen.getByText("разрешённый тест 2")).toBeVisible();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      dispose();
    },
  );

  it("clears loaded stream data and hides the load button when session access is revoked", async () => {
    const user = userEvent.setup();
    const load = vi
      .fn<NonNullable<ContestSession["runTest"]>>()
      .mockResolvedValue(new TextEncoder().encode("секретный полный вывод"));
    const { app, dispose, session } = renderRun(
      { output: { sizeBytes: 100, preview: "фрагмент" } },
      load,
    );

    await user.click(await screen.findByRole("button", { name: EXPAND_LABEL }));
    expect(await screen.findByText("секретный полный вывод")).toBeVisible();

    const { runTest: _revoked, ...withoutRunTest } = session;
    act(() => {
      app.setSession(withoutRunTest);
    });

    expect(screen.queryByText("секретный полный вывод")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: EXPAND_LABEL })).not.toBeInTheDocument();
    expect(
      within(document.body).getByText("Полные данные теста недоступны для текущей сессии"),
    ).toBeVisible();
    dispose();
  });
});
