import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  type ContestRef,
  type Language,
  languageId,
  type ProblemId,
  problemId,
  providerError,
  type ResourceLimits,
  type RunJob,
  type Runner,
  type RunReport,
  type SampleTest,
} from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";
import {
  DEFAULT_LOCAL_LIMITS,
  LocalRunPanel,
  type LocalRunPanelProps,
  LocalRunResult,
} from "@better-judge/ui/local-run";

import { en } from "../src/english.ts";
import { type Messages, MessagesContext, ru } from "../src/i18n/messages.ts";
import { resolveLimits } from "../src/local-run/local-run-model.ts";
import { useLocalRunExecution } from "../src/local-run/use-local-run.ts";
import { createMockProvider, createMockRouter, TEST_INSTANCE } from "./support/mock-provider.ts";

const CPP_LANG: Language = {
  id: languageId("1"),
  shortName: "g++",
  name: "GNU C++20",
  toolchain: { family: "cpp", kind: "g++", version: "13.2" },
};

const PYTHON_LANG: Language = {
  id: languageId("2"),
  shortName: "py3",
  name: "Python 3.12",
  toolchain: { family: "python", kind: "python", version: "3.12" },
};

const HASKELL_LANG: Language = {
  id: languageId("3"),
  shortName: "ghc",
  name: "Haskell GHC",
};

const SAMPLES: readonly SampleTest[] = [
  { input: "1 2\n", expected: "3\n" },
  { input: "10 20\n", expected: "30\n" },
];

type PanelRenderOptions = {
  readonly messages?: Messages;
  readonly contestRef?: ContestRef;
  readonly problemId?: ProblemId;
  readonly runner?: Runner;
  readonly language?: Language;
  readonly samples?: readonly SampleTest[];
  readonly limits?: ResourceLimits;
  readonly defaultLimits?: ResourceLimits;
  readonly source?: string;
  readonly loadPublishedCompilerOptions?: LocalRunPanelProps["loadPublishedCompilerOptions"];
  readonly manualCompilerOptions?: string;
};

const renderPanel = (options: PanelRenderOptions) => {
  const app = createContestApp({
    provider: createMockProvider(),
    instance: TEST_INSTANCE,
    ...(options.runner !== undefined && { runner: options.runner }),
  });
  const router = createMockRouter();
  const defaults = {
    language: CPP_LANG,
    problemId: problemId("A"),
    samples: SAMPLES,
    source: "int main() { return 0; }",
    ...options,
  };

  const buildElement = (overrides: PanelRenderOptions) => {
    const merged = { ...defaults, ...overrides };
    const panelApp = overrides.runner === undefined ? app : { ...app, runner: overrides.runner };
    return (
      <MessagesContext value={merged.messages ?? ru}>
        <ContestAppProvider app={panelApp} disableToaster router={router}>
          <LocalRunPanel
            {...(merged.contestRef !== undefined && { contestRef: merged.contestRef })}
            {...(merged.defaultLimits !== undefined && { defaultLimits: merged.defaultLimits })}
            language={merged.language}
            {...(merged.limits !== undefined && { limits: merged.limits })}
            {...(merged.loadPublishedCompilerOptions !== undefined && {
              loadPublishedCompilerOptions: merged.loadPublishedCompilerOptions,
            })}
            {...(merged.manualCompilerOptions !== undefined && {
              manualCompilerOptions: merged.manualCompilerOptions,
            })}
            problemId={merged.problemId}
            samples={merged.samples}
            source={merged.source}
          />
        </ContestAppProvider>
      </MessagesContext>
    );
  };

  const view = render(buildElement({}));

  return {
    app,
    ...view,
    rerenderPanel: (overrides: PanelRenderOptions) => {
      view.rerender(buildElement(overrides));
    },
  };
};

it("shows TL only in the verdict, even when a crash was expected", () => {
  const test = { id: "timeout", input: "1", expectCrash: true } as const;
  render(
    <LocalRunResult
      report={{
        kind: "executed",
        approximate: false,
        tests: [{ ...test, verdict: "TL", stdout: "", stderr: "Превышен лимит времени (TL)." }],
      }}
      submittedTests={[test]}
    />,
  );
  expect(screen.getByRole("button", { name: "Тест 1· TL" })).toBeVisible();
  expect(screen.getByText("<пусто>")).toHaveClass("text-muted");
  expect(screen.queryByText(/Превышен лимит времени/u)).toBeNull();
  expect(screen.queryByText("Ошибка")).toBeNull();
  expect(screen.queryByText("Диагностика")).toBeNull();
});

it("keeps OK and notes ungraded custom tests mixed with passing samples", () => {
  const tests = [
    { id: "sample-1", input: "1", expected: "1" },
    { id: "custom-1", input: "31.1 10" },
  ] as const;
  const report: RunReport = {
    kind: "executed",
    approximate: false,
    tests: [
      { id: "sample-1", expected: "1", verdict: "OK", stdout: "1", stderr: "" },
      { id: "custom-1", verdict: "unchecked", stdout: "YES", stderr: "" },
    ],
  };
  const { rerender } = render(
    <MessagesContext value={en}>
      <LocalRunResult report={report} submittedTests={tests} />
    </MessagesContext>,
  );
  expect(screen.getByText("OK")).toBeVisible();
  expect(screen.getByText("1 test ran without expected output")).toBeVisible();

  rerender(
    <MessagesContext value={ru}>
      <LocalRunResult report={report} submittedTests={tests} />
    </MessagesContext>,
  );
  expect(screen.getByText("OK")).toBeVisible();
  expect(screen.getByText("Вывод в одном тесте не проверялся")).toBeVisible();

  const multipleUnchecked: RunReport = {
    kind: "executed",
    approximate: false,
    tests: [
      { id: "sample-1", expected: "1", verdict: "OK", stdout: "1", stderr: "" },
      { id: "custom-1", verdict: "unchecked", stdout: "YES", stderr: "" },
      { id: "custom-2", verdict: "unchecked", stdout: "NO", stderr: "" },
    ],
  };
  rerender(
    <MessagesContext value={ru}>
      <LocalRunResult
        report={multipleUnchecked}
        submittedTests={[...tests, { id: "custom-2", input: "0 0" }]}
      />
    </MessagesContext>,
  );
  expect(screen.getByText("Вывод в 2 тестах не проверялся")).toBeVisible();
});

it("reports a partial summary when an ungraded custom test fails alongside passing samples", () => {
  const tests = [
    { id: "sample-1", input: "1", expected: "1" },
    { id: "custom-1", input: "ok" },
    { id: "custom-2", input: "bad" },
  ] as const;
  const { rerender } = render(
    <MessagesContext value={en}>
      <LocalRunResult
        report={{
          kind: "executed",
          approximate: false,
          tests: [
            { id: "sample-1", expected: "1", verdict: "OK", stdout: "1", stderr: "" },
            { id: "custom-1", verdict: "unchecked", stdout: "2", stderr: "" },
            { id: "custom-2", verdict: "RT", stdout: "", stderr: "boom" },
          ],
        }}
        submittedTests={tests}
      />
    </MessagesContext>,
  );
  expect(screen.getByText("1 of 2 tests passed")).toBeVisible();
  expect(screen.getByText("1 test ran without expected output")).toBeVisible();
  expect(screen.queryByText("OK")).toBeNull();
  expect(screen.getByRole("button", { name: "Test 3· RT" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  rerender(
    <MessagesContext value={en}>
      <LocalRunResult
        report={{
          kind: "executed",
          approximate: false,
          tests: [
            { id: "sample-1", expected: "1", verdict: "WA", stdout: "0", stderr: "" },
            { id: "custom-1", verdict: "unchecked", stdout: "2", stderr: "" },
            { id: "custom-2", verdict: "RT", stdout: "", stderr: "boom" },
          ],
        }}
        submittedTests={tests}
      />
    </MessagesContext>,
  );
  expect(screen.getByText("0 of 2 tests passed")).toBeVisible();
  expect(screen.getByText("1 test ran without expected output")).toBeVisible();
});

describe("LocalRunPanel", () => {
  it("loads and applies published options on demand without repeating them in the output", async () => {
    const user = userEvent.setup();
    const text = "-std=gnu++17 -Wno-logical-op";
    const load = vi.fn().mockResolvedValue(text);
    const run = vi.fn<Runner["run"]>().mockResolvedValue({
      kind: "compileError",
      compilerLog: "example",
      approximate: false,
      compileOptions: { source: "published", text, unsupported: ["-Wno-logical-op"] },
    });
    const { app } = renderPanel({
      runner: { families: ["cpp"], run },
      loadPublishedCompilerOptions: load,
    });
    expect(load).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Запустить" }));
    expect(await screen.findByText("Ошибка компиляции")).toBeVisible();
    expect(screen.queryByText(text)).toBeNull();
    expect(run.mock.lastCall?.[0].compileOptions).toEqual({ published: text });
    expect(load.mock.lastCall?.[0]).toBe(run.mock.lastCall?.[1]);
    app.dispose();
  });

  it("uses an explicitly empty manual profile without importing options", async () => {
    const user = userEvent.setup();
    const load = vi.fn();
    const run = vi.fn<Runner["run"]>().mockResolvedValue({
      kind: "executed",
      tests: [],
      approximate: false,
    });
    const { app } = renderPanel({
      runner: { families: ["cpp"], run },
      loadPublishedCompilerOptions: load,
      manualCompilerOptions: "",
    });
    await user.click(screen.getByRole("button", { name: "Запустить" }));
    expect(load).not.toHaveBeenCalled();
    expect(run.mock.lastCall?.[0].compileOptions).toEqual({ manual: "" });
    app.dispose();
  });

  it("renders nothing when ContestApp has no runner", () => {
    const { app, container } = renderPanel({});
    expect(container).toBeEmptyDOMElement();
    app.dispose();
  });

  it("hides run buttons for languages without a supported toolchain family", () => {
    const runner: Runner = {
      families: ["cpp"],
      run: vi.fn(),
    };

    const first = renderPanel({ runner, language: HASKELL_LANG });
    expect(screen.queryByRole("button", { name: "Запустить" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "На примерах" })).not.toBeInTheDocument();
    first.unmount();
    first.app.dispose();

    const second = renderPanel({ runner, language: PYTHON_LANG });
    expect(screen.queryByRole("button", { name: "Запустить" })).not.toBeInTheDocument();
    second.app.dispose();
  });

  it("hides the samples button and defaults to custom input when samples are empty", () => {
    const runner: Runner = {
      families: ["cpp"],
      run: vi.fn(),
    };

    const { app } = renderPanel({ runner, samples: [] });
    expect(screen.queryByRole("button", { name: "На примерах" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Свой ввод" })).toBeInTheDocument();
    expect(screen.getByLabelText("Свой ввод")).toBeInTheDocument();
    app.dispose();
  });

  it("selects late-arriving samples until a user chooses custom input", async () => {
    const user = userEvent.setup();
    const runner = { families: ["cpp"], run: vi.fn() } satisfies Runner;
    const { app, rerenderPanel } = renderPanel({ runner, samples: [] });
    rerenderPanel({ samples: SAMPLES });
    expect(screen.getByRole("button", { name: "На примерах" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(screen.getByRole("button", { name: "Свой ввод" }));
    rerenderPanel({ samples: [] });
    rerenderPanel({ samples: SAMPLES });
    expect(screen.getByLabelText("Свой ввод")).toBeInTheDocument();
    app.dispose();
  });

  it.each([
    { instance: TEST_INSTANCE, contestId: "2" },
    { instance: { ...TEST_INSTANCE, entryPath: "/another" }, contestId: "1" },
    { instance: { ...TEST_INSTANCE, origin: "https://another.example" }, contestId: "1" },
  ])(
    "resets the form when the contest identity changes to $contestId at $instance",
    async (contestRef) => {
      const user = userEvent.setup();
      const runner = { families: ["cpp"], run: vi.fn() } satisfies Runner;
      const first = { instance: TEST_INSTANCE, contestId: "1" };
      const { app, rerenderPanel } = renderPanel({ runner, contestRef: first });

      await user.click(screen.getByRole("button", { name: "Свой ввод" }));
      await user.type(screen.getByRole("textbox", { name: "Свой ввод" }), "previous input");
      await user.type(screen.getByRole("textbox", { name: "Ожидаемый вывод" }), "previous output");

      rerenderPanel({
        contestRef: { contestId: first.contestId, instance: { ...first.instance } },
      });
      expect(screen.getByRole("textbox", { name: "Свой ввод" })).toHaveValue("previous input");
      expect(screen.getByRole("textbox", { name: "Ожидаемый вывод" })).toHaveValue(
        "previous output",
      );

      rerenderPanel({ contestRef });
      expect(screen.getByRole("button", { name: "На примерах" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await user.click(screen.getByRole("button", { name: "Свой ввод" }));
      expect(screen.getByRole("textbox", { name: "Свой ввод" })).toHaveValue("");
      expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
      expect(screen.getByRole("textbox", { name: "Ожидаемый вывод" })).toHaveValue("");
      app.dispose();
    },
  );

  it("passes the full Language object in RunJob and renders OK summary with approximation note", async () => {
    const user = userEvent.setup();
    const runSpy = vi.fn(
      (_job: RunJob): Promise<RunReport> =>
        Promise.resolve({
          kind: "executed",
          approximate: true,
          tests: [
            {
              id: "sample-1",
              expected: "3\n",
              verdict: "OK",
              stdout: "3\n",
              stderr: "",
              timeMs: 4,
            },
            {
              id: "sample-2",
              expected: "30\n",
              verdict: "OK",
              stdout: "30\n",
              stderr: "",
              timeMs: 5,
            },
          ],
        }),
    );
    const { app } = renderPanel({ runner: { families: ["cpp"], run: runSpy } });

    await user.click(screen.getByRole("button", { name: "Запустить" }));

    await waitFor(() => {
      expect(screen.getAllByText("OK").length).toBeGreaterThan(0);
    });
    expect(runSpy).toHaveBeenCalledTimes(1);
    expect(runSpy.mock.calls[0]?.[0].language).toEqual(CPP_LANG);
    expect(
      screen.getByText(/Локальная проверка приблизительна:.*sizeof\(long\)/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Профиль по умолчанию: компилятор контеста не распознан"),
    ).not.toBeInTheDocument();
    app.dispose();
  });

  it("retains the compiler error and hides the default-profile notice for approximate reports", async () => {
    const user = userEvent.setup();
    const runner: Runner = {
      families: ["cpp"],
      run: vi.fn(
        (): Promise<RunReport> =>
          Promise.resolve({
            kind: "compileError",
            compilerLog: "main.cpp:3:5: error: expected ';'",
            approximate: true,
          }),
      ),
    };
    const { app } = renderPanel({ runner });

    await user.click(screen.getByRole("button", { name: "Запустить" }));

    await waitFor(() => {
      expect(screen.getByText("Ошибка компиляции")).toBeInTheDocument();
    });
    expect(screen.getByRole("region", { name: "Вывод компилятора" })).toHaveTextContent(
      "main.cpp:3:5: error: expected ';'",
    );
    expect(
      screen.queryByText("Профиль по умолчанию: компилятор контеста не распознан"),
    ).not.toBeInTheDocument();
    app.dispose();
  });

  it("renders partial summary with WA, RT, TL, ML failure pills and diff output", async () => {
    const user = userEvent.setup();
    const fiveSamples: readonly SampleTest[] = [
      { input: "1", expected: "1" },
      { input: "2", expected: "2" },
      { input: "3", expected: "3" },
      { input: "4", expected: "4" },
      { input: "5", expected: "5" },
    ];
    const runner: Runner = {
      families: ["cpp"],
      run: vi.fn(
        (): Promise<RunReport> =>
          Promise.resolve({
            kind: "executed",
            approximate: false,
            tests: [
              { id: "sample-1", expected: "1", verdict: "OK", stdout: "1", stderr: "debug" },
              { id: "sample-2", expected: "2", verdict: "WA", stdout: "99", stderr: "" },
              {
                id: "sample-3",
                expected: "3",
                verdict: "RT",
                stdout: "before crash",
                stderr: [
                  "unexpected token: '+' at line 8",
                  "token=PLUS line=8",
                  "EJSID=fixture-secret password=fixture-pass access_token=fixture-access",
                  "Authorization: Bearer fixture-bearer",
                  "Cookie: session=fixture-cookie",
                  "https://fixture.invalid/?token=fixture-url&line=8",
                  "",
                ].join("\n"),
              },
              { id: "sample-4", expected: "4", verdict: "TL", stdout: "", stderr: "" },
              { id: "sample-5", expected: "5", verdict: "ML", stdout: "", stderr: "" },
            ],
          }),
      ),
    };
    const { app } = renderPanel({ runner, samples: fiveSamples });

    await user.click(screen.getByRole("button", { name: "Запустить" }));

    await waitFor(() => {
      expect(screen.getByText("Пройден 1 из 5 тестов")).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Тест 2· WA" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Тест 3· RT" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Тест 4· TL" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Тест 5· ML" })).toBeInTheDocument();
    // First failed test (WA) is selected by default: expected and received sit side by side.
    expect(screen.getByText("Ожидается")).toBeInTheDocument();
    expect(screen.getByText("Получено")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Тест 3· RT" }));
    const text = [
      "unexpected token: '+' at line 8",
      "token=PLUS line=8",
      "EJSID=[скрыто] password=[скрыто] access_token=[скрыто]",
      "Authorization: [скрыто]",
      "Cookie: [скрыто]",
      "https://fixture.invalid/?token=[скрыто]&line=8",
      "",
    ].join("\n");
    expect(screen.getByRole("region", { name: "Ошибка" }).textContent).toBe(text);
    expect(screen.getByText("Ошибка")).toBeVisible();
    expect(screen.getByText("Ошибка")).toHaveClass("text-bad");
    expect(screen.getByText("before crash")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
    expect(await navigator.clipboard.readText()).toBe(text);
    await user.click(screen.getByRole("button", { name: "Тест 1", pressed: false }));
    expect(screen.getByRole("region", { name: "Диагностика" })).toHaveTextContent("debug");
    expect(screen.queryByText("Ошибка")).toBeNull();
    app.dispose();
  });

  it("strictly distinguishes expected: undefined (unchecked -> Запуск выполнен) from expected: '' (graded)", async () => {
    const user = userEvent.setup();
    const seenJobs: RunJob[] = [];
    const runner: Runner = {
      families: ["cpp"],
      run: vi.fn((job: RunJob): Promise<RunReport> => {
        seenJobs.push(job);
        const test = job.tests[0];
        if (test?.expected === undefined) {
          return Promise.resolve({
            kind: "executed",
            approximate: false,
            tests: [{ id: "custom", verdict: "unchecked", stdout: "hi", stderr: "" }],
          });
        }
        return Promise.resolve({
          kind: "executed",
          approximate: false,
          tests: [
            {
              id: "custom",
              expected: test.expected,
              verdict: test.expected === "hi" ? "OK" : "WA",
              stdout: "hi",
              stderr: "",
            },
          ],
        });
      }),
    };

    const { app } = renderPanel({ runner, samples: [] });

    // Custom input without checking expected -> expected is undefined -> "Запуск выполнен".
    await user.type(screen.getByLabelText("Свой ввод"), "42");
    await user.click(screen.getByRole("button", { name: "Запустить" }));

    await waitFor(() => {
      expect(screen.getByText("Запуск выполнен")).toBeInTheDocument();
    });
    expect(seenJobs[0]?.tests[0]?.expected).toBeUndefined();

    // A filled field opts in to checking the expected output.
    await user.type(screen.getByPlaceholderText("Можно не заполнять"), "different output");
    await user.click(screen.getByRole("button", { name: "Запустить" }));

    await waitFor(() => {
      expect(screen.getByText("Пройдено 0 из 1 теста")).toBeInTheDocument();
    });
    expect(seenJobs[1]?.tests[0]?.expected).toBe("different output");
    app.dispose();
  });

  it("allows a new run immediately after programmatic cancellation", () => {
    const signals: (AbortSignal | undefined)[] = [];
    const runner: Runner = {
      families: ["cpp"],
      run: (_job, signal) => {
        signals.push(signal);
        return Promise.withResolvers<RunReport>().promise;
      },
    };
    const job = { language: CPP_LANG, source: "", tests: [], limits: DEFAULT_LOCAL_LIMITS };
    const { result } = renderHook(() => useLocalRunExecution(runner));
    act(() => {
      result.current.start(job);
      result.current.stop();
      result.current.start(job);
    });
    expect(signals).toHaveLength(2);
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);
    expect(result.current.state.running).toBe(true);
  });

  it("guards against double clicks and indicates busy state and aborts on unmount", () => {
    const signals: (AbortSignal | undefined)[] = [];
    const runner: Runner = {
      families: ["cpp"],
      run: vi.fn(
        (_job: RunJob, signal?: AbortSignal): Promise<RunReport> =>
          new Promise((_resolve, reject) => {
            signals.push(signal);
            signal?.addEventListener("abort", () => {
              reject(new DOMException("Aborted", "AbortError"));
            });
          }),
      ),
    };

    const { app, unmount } = renderPanel({ runner });
    const runButton = screen.getByRole("button", { name: "Запустить" });

    // Batch both clicks before React commits the disabled state.
    act(() => {
      fireEvent.click(runButton);
      expect(screen.getByRole("button", { name: "Запустить" })).toBe(runButton);
      fireEvent.click(runButton);
    });
    expect(signals).toHaveLength(1);
    expect(signals[0]?.aborted).toBe(false);

    expect(runButton).toBeDisabled();
    expect(runButton).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByRole("button", { name: "Остановить" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Запуск");
    unmount();
    expect(signals[0]?.aborted).toBe(true);
    app.dispose();
  });

  it("shows concrete technical error details when runner.run rejects", async () => {
    const user = userEvent.setup();
    const runner: Runner = {
      families: ["cpp"],
      run: vi.fn((): Promise<RunReport> => Promise.reject(new Error("WASM OOM (64 MiB)"))),
    };

    const { app } = renderPanel({ runner });
    await user.click(screen.getByRole("button", { name: "Запустить" }));

    await waitFor(() => {
      expect(screen.getByText("Ошибка локального запуска")).toBeInTheDocument();
    });
    expect(screen.getByText("WASM OOM (64 MiB)")).toBeInTheDocument();
    app.dispose();
  });

  it("displays and copies only the safe runner asset diagnostic", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    const diagnostic = `"native.json" — сбой запроса файла (unexpected redirect)`;
    const runner: Runner = {
      families: ["cpp"],
      run: () =>
        Promise.reject(
          providerError({ kind: "offline", retryable: true }, new Error("private response"), {
            reason: "runner-asset-transport",
            notice: { key: "asset", file: "native.json", issue: { key: "assetFetch" } },
            uiDiagnostic: "unexpected redirect",
          }),
        ),
    };
    const { app } = renderPanel({ runner });
    await user.click(screen.getByRole("button", { name: "Запустить" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(diagnostic);
    expect(alert).not.toHaveTextContent(/private response|runner-asset-transport/u);

    await user.click(within(alert).getByRole("button", { name: "Скопировать ошибку" }));
    expect(writeText).toHaveBeenCalledExactlyOnceWith(diagnostic);
    app.dispose();
  });

  it("aborts an in-flight run and clears stale results when problemId or language changes", async () => {
    const user = userEvent.setup();
    const signals: (AbortSignal | undefined)[] = [];
    const deferreds: PromiseWithResolvers<RunReport>[] = [];
    const runner: Runner = {
      families: ["cpp", "python"],
      run: vi.fn((_job: RunJob, signal?: AbortSignal): Promise<RunReport> => {
        signals.push(signal);
        const deferred = Promise.withResolvers<RunReport>();
        deferreds.push(deferred);
        return deferred.promise;
      }),
    };

    const { app, rerenderPanel } = renderPanel({
      problemId: problemId("A"),
      language: CPP_LANG,
      runner,
    });

    // 1. Start a C++ run on problem A and switch to problem B (Python) while it is in flight.
    await user.click(screen.getByRole("button", { name: "Запустить" }));
    expect(signals).toHaveLength(1);
    expect(signals[0]?.aborted).toBe(false);
    expect(screen.getByRole("button", { name: "Запустить" })).toBeDisabled();

    rerenderPanel({ problemId: problemId("B"), language: PYTHON_LANG });
    expect(signals[0]?.aborted).toBe(true);
    expect(screen.getByRole("button", { name: "Запустить" })).toBeInTheDocument();

    // Even if the stale problem-A promise later resolves with a C++ CE log, it must never render.
    act(() => {
      deferreds[0]?.resolve({
        kind: "compileError",
        compilerLog: "problem-A.cpp:1:1: error: stale",
        approximate: false,
      });
    });
    await Promise.resolve();
    expect(screen.queryByText("Ошибка компиляции")).not.toBeInTheDocument();

    // 2. Complete a CE run on problem B (C++), then switch language to Python on the same problem.
    rerenderPanel({ problemId: problemId("B"), language: CPP_LANG });
    await user.click(screen.getByRole("button", { name: "Запустить" }));
    act(() => {
      deferreds[1]?.resolve({
        kind: "compileError",
        compilerLog: "problem-B.cpp:4:2: error: missing semicolon",
        approximate: false,
      });
    });
    await waitFor(() => {
      expect(screen.getByText("Ошибка компиляции")).toBeInTheDocument();
    });

    rerenderPanel({ problemId: problemId("B"), language: PYTHON_LANG });
    expect(screen.queryByText("Ошибка компиляции")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Вывод компилятора" })).not.toBeInTheDocument();

    // 3. Start a Python run on problem B, then switch to an unsupported language: must still abort.
    await user.click(screen.getByRole("button", { name: "Запустить" }));
    expect(signals).toHaveLength(3);
    expect(signals[2]?.aborted).toBe(false);

    rerenderPanel({ problemId: problemId("B"), language: HASKELL_LANG });
    expect(signals[2]?.aborted).toBe(true);
    app.dispose();
  });

  it("lets a replacement runner run the same problem and ignores the old runner's late report", async () => {
    const user = userEvent.setup();
    const pending = Promise.withResolvers<RunReport>();
    const oldRun = vi.fn<Runner["run"]>().mockReturnValue(pending.promise);
    const { app, rerenderPanel } = renderPanel({ runner: { families: ["cpp"], run: oldRun } });
    await user.click(screen.getByRole("button", { name: "Запустить" }));
    const originalSignal = oldRun.mock.calls[0]?.[1];
    expect(originalSignal?.aborted).toBe(false);

    const newRun = vi.fn<Runner["run"]>().mockResolvedValue({
      kind: "compileError",
      compilerLog: "new runner diagnostic",
      approximate: false,
    });
    rerenderPanel({ runner: { families: ["cpp"], run: newRun } });
    expect(originalSignal?.aborted).toBe(true);
    const runButton = screen.getByRole("button", { name: "Запустить" });
    expect(runButton).toBeEnabled();
    await user.click(runButton);
    expect(newRun).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("region", { name: "Вывод компилятора" })).toHaveTextContent(
      "new runner diagnostic",
    );

    await act(async () => {
      pending.resolve({
        kind: "compileError",
        compilerLog: "stale diagnostic",
        approximate: false,
      });
      await pending.promise;
    });
    expect(screen.getByRole("region", { name: "Вывод компилятора" })).toHaveTextContent(
      "new runner diagnostic",
    );
    expect(screen.queryByText("stale diagnostic")).not.toBeInTheDocument();
    rerenderPanel({ runner: { families: ["cpp"], run: oldRun } });
    expect(screen.queryByRole("region", { name: "Вывод компилятора" })).not.toBeInTheDocument();
    app.dispose();
  });

  it("resets running state and unlocks Run button if runner.run self-aborts with AbortError", async () => {
    const user = userEvent.setup();
    const seenSignals: (AbortSignal | undefined)[] = [];
    let attempt = 0;
    const runner: Runner = {
      families: ["cpp"],
      run: vi.fn((_job: RunJob, signal?: AbortSignal): Promise<RunReport> => {
        seenSignals.push(signal);
        attempt += 1;
        if (attempt === 1) {
          return Promise.reject(new DOMException("Worker self-aborted", "AbortError"));
        }
        return Promise.resolve({
          kind: "executed",
          approximate: false,
          tests: [{ id: "sample-1", expected: "3\n", verdict: "OK", stdout: "3\n", stderr: "" }],
        });
      }),
    };

    const { app } = renderPanel({ runner });
    await user.click(screen.getByRole("button", { name: "Запустить" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Запустить" })).toBeInTheDocument();
    });
    expect(seenSignals[0]?.aborted).toBe(false);
    expect(screen.queryByRole("button", { name: "Остановить" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Локальный запуск отменён.");

    // Clicking Run again must work immediately because runningRef was cleared.
    await user.click(screen.getByRole("button", { name: "Запустить" }));
    await waitFor(() => {
      expect(screen.getAllByText("OK").length).toBeGreaterThan(0);
    });
    expect(runner.run).toHaveBeenCalledTimes(2);
    app.dispose();
  });

  it("merges incomplete problem limits with contest defaultLimits and fallback defaults", async () => {
    expect(resolveLimits()).toEqual(DEFAULT_LOCAL_LIMITS);
    expect(
      resolveLimits({
        limits: { timeMs: 2500 },
        defaultLimits: { timeMs: 5000, memoryBytes: 256 * 1024 * 1024 },
      }),
    ).toEqual({ timeMs: 2500, memoryBytes: 256 * 1024 * 1024 });
    expect(
      resolveLimits({
        limits: { memoryBytes: 128 * 1024 * 1024 },
        defaultLimits: { timeMs: 3000 },
      }),
    ).toEqual({
      timeMs: 3000,
      memoryBytes: 128 * 1024 * 1024,
    });
    expect(resolveLimits({ defaultLimits: { memoryBytes: 512 * 1024 * 1024 } })).toEqual({
      timeMs: DEFAULT_LOCAL_LIMITS.timeMs,
      memoryBytes: 512 * 1024 * 1024,
    });

    const user = userEvent.setup();
    const runSpy = vi.fn(
      (_job: RunJob): Promise<RunReport> =>
        Promise.resolve({
          kind: "executed",
          approximate: false,
          tests: [{ id: "sample-1", expected: "3\n", verdict: "OK", stdout: "3\n", stderr: "" }],
        }),
    );
    const { app } = renderPanel({
      runner: { families: ["cpp"], run: runSpy },
      limits: { timeMs: 2500 },
      defaultLimits: { timeMs: 5000, memoryBytes: 256 * 1024 * 1024 },
    });

    await user.click(screen.getByRole("button", { name: "Запустить" }));
    await waitFor(() => {
      expect(runSpy).toHaveBeenCalledTimes(1);
    });
    expect(runSpy.mock.calls[0]?.[0].limits).toEqual({
      timeMs: 2500,
      memoryBytes: 256 * 1024 * 1024,
    });
    app.dispose();
  });

  it("applies relative hit-44 touch target classes to sample and result switcher buttons", async () => {
    const user = userEvent.setup();
    const runner: Runner = {
      families: ["cpp"],
      run: vi.fn(
        (): Promise<RunReport> =>
          Promise.resolve({
            kind: "executed",
            approximate: false,
            tests: [
              { id: "sample-1", expected: "3\n", verdict: "OK", stdout: "3\n", stderr: "" },
              { id: "sample-2", expected: "30\n", verdict: "WA", stdout: "99\n", stderr: "" },
            ],
          }),
      ),
    };
    const { app } = renderPanel({ runner });

    const sampleButton = screen.getByRole("button", { name: "Тест 1" });
    expect(sampleButton).toHaveClass("hit-44", "relative");

    await user.click(screen.getByRole("button", { name: "Запустить" }));
    await waitFor(() => {
      expect(screen.getByText("Пройден 1 из 2 тестов")).toBeInTheDocument();
    });

    const resultButtons = screen.getAllByRole("button", { name: /Тест [12]/ });
    // 2 sample switcher buttons + 2 result switcher buttons.
    expect(resultButtons).toHaveLength(4);
    for (const button of resultButtons) {
      expect(button).toHaveClass("hit-44", "relative");
    }
    app.dispose();
  });

  it("shows the optional expected output field without a checkbox", async () => {
    const user = userEvent.setup();
    const runner: Runner = {
      families: ["cpp"],
      run: vi.fn(
        (): Promise<RunReport> =>
          Promise.resolve({
            kind: "executed",
            approximate: false,
            tests: [{ id: "custom", verdict: "unchecked", stdout: "", stderr: "" }],
          }),
      ),
    };
    const { app } = renderPanel({ runner });

    await user.click(screen.getByRole("button", { name: "Свой ввод" }));
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Ожидаемый вывод" })).toHaveAttribute(
      "placeholder",
      "Можно не заполнять",
    );
    app.dispose();
  });
});

it("keeps a run and custom input across language changes, translating only its diagnostics", async () => {
  const user = userEvent.setup();
  const pending = Promise.withResolvers<RunReport>();
  const run = vi.fn((_job: RunJob, _signal?: AbortSignal) => pending.promise);
  const { app, rerenderPanel } = renderPanel({ runner: { families: ["cpp"], run }, samples: [] });
  const input = screen.getByRole("textbox", { name: "Свой ввод" });
  await user.type(input, "привет");
  await user.click(screen.getByRole("button", { name: "Запустить" }));
  await waitFor(() => {
    expect(run).toHaveBeenCalledOnce();
  });
  rerenderPanel({ messages: en });
  expect(run.mock.calls[0]?.[1]?.aborted).toBe(false);
  expect(screen.getByRole("textbox", { name: "Custom input" })).toHaveValue("привет");
  const id = run.mock.calls[0]?.[0].tests[0]?.id ?? "";
  pending.resolve({
    kind: "executed",
    approximate: false,
    tests: [
      {
        id,
        verdict: "RT",
        stdout: "привет",
        stderr: "raw ошибка",
        diagnostic: { kind: "exit", code: 42 },
      },
    ],
  });
  expect(await screen.findByText(/Program exited with code 42/u)).toHaveTextContent("raw ошибка");
  rerenderPanel({ messages: ru });
  expect(screen.getByText(/Программа завершилась с кодом 42/u)).toHaveTextContent("raw ошибка");
  expect(run).toHaveBeenCalledOnce();
  app.dispose();
});
