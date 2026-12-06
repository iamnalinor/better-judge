import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  type ContestSession,
  problemId,
  type RunDetails,
  runId,
  type TestData,
  type TestDataKind,
} from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";
import { RunDetailView } from "@better-judge/ui/screens";

import {
  createMockProvider,
  createMockRouter,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
} from "./support/mock-provider.ts";

const LOAD_LABEL = "Загрузить данные теста";

const renderRun = (
  data: Readonly<Partial<Record<TestDataKind, TestData>>>,
  runTest: NonNullable<ContestSession["runTest"]>,
) => {
  const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
  const result: RunDetails = {
    id: runId("1"),
    problemId: problemId("1"),
    submittedAt: 0,
    verdict: { kind: "WA" },
    protocolDepth: "testData",
    tests: [{ number: 1, verdict: { kind: "WA" }, data }],
  };
  app.setSession({
    ...createMockSession(),
    protocolDepth: "testData",
    run: () => Promise.resolve(result),
    runTest,
  });

  const view = render(
    <ContestAppProvider app={app} router={createMockRouter()}>
      <RunDetailView contestId={TEST_CONTEST_REF.contestId} runId="1" />
    </ContestAppProvider>,
  );
  return { ...view, dispose: app.dispose };
};

describe("run test streams", () => {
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
      expect(screen.getByText("Получено: показан фрагмент")).toBeVisible();
      expect(container.querySelector(":scope .bj-tone-bad-text")).toBeNull();

      await user.click(screen.getByRole("button", { name: LOAD_LABEL }));
      expect(await screen.findAllByText(result)).not.toHaveLength(0);
      expect(container.querySelector(":scope .bj-tone-bad-text") !== null).toBe(tone);
      expect(screen.queryByRole("button", { name: LOAD_LABEL })).not.toBeInTheDocument();
      expect(load).toHaveBeenCalledTimes(2);
      dispose();
    },
  );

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
    expect(screen.queryByText(/показан фрагмент/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: LOAD_LABEL })).not.toBeInTheDocument();
    expect(load).not.toHaveBeenCalled();
    dispose();
  });

  it("distinguishes an unknown preview and metadata only and skips streams without access markers", async () => {
    const user = userEvent.setup();
    const load = vi
      .fn<NonNullable<ContestSession["runTest"]>>()
      .mockResolvedValue(new TextEncoder().encode("готово"));
    const { container, dispose } = renderRun(
      {
        output: { sizeBytes: 12 },
        input: { binary: true },
        answer: { preview: "готов" },
      },
      load,
    );
    expect(await screen.findByText("Ожидается: полнота текста неизвестна")).toBeVisible();
    expect(screen.getByText("Получено: доступны только сведения о файле")).toBeVisible();
    expect(container.querySelector(":scope .bj-tone-bad-text")).toBeNull();

    await user.click(screen.getByRole("button", { name: LOAD_LABEL }));
    expect(await screen.findAllByText("готово")).toHaveLength(2);
    expect(load.mock.calls.map((call) => call[2])).toEqual(["output", "answer"]);
    dispose();
  });

  it("does not offer full reads for a test with no exposed data in an otherwise detailed protocol", async () => {
    const load = vi.fn<NonNullable<ContestSession["runTest"]>>();
    const { dispose } = renderRun({}, load);
    expect(await screen.findByRole("heading", { name: /Посылка 1/ })).toBeVisible();
    expect(screen.queryByRole("button", { name: LOAD_LABEL })).not.toBeInTheDocument();
    expect(load).not.toHaveBeenCalled();
    dispose();
  });
});
