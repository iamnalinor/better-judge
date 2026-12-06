import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  type Language,
  languageId,
  type RunJob,
  type Runner,
  type RunReport,
  type SampleTest,
} from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";
import { LocalRunPanel } from "@better-judge/ui/local-run";

import { createStubProvider, createStubRouter, TEST_INSTANCE } from "./support/stub-provider.ts";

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

const renderPanel = (options: {
  readonly runner?: Runner;
  readonly language?: Language;
  readonly samples?: readonly SampleTest[];
  readonly source?: string;
}) => {
  const app = createContestApp({
    provider: createStubProvider(),
    instance: TEST_INSTANCE,
    ...(options.runner !== undefined && { runner: options.runner }),
  });

  const view = render(
    <ContestAppProvider app={app} router={createStubRouter()}>
      <LocalRunPanel
        language={options.language ?? CPP_LANG}
        samples={options.samples ?? SAMPLES}
        source={options.source ?? "int main() { return 0; }"}
      />
    </ContestAppProvider>,
  );

  return { app, ...view };
};

describe("LocalRunPanel", () => {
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

  it("passes the full Language object in RunJob and renders OK summary with approximation note", async () => {
    const user = userEvent.setup();
    const runSpy = vi.fn(
      (_job: RunJob): Promise<RunReport> =>
        Promise.resolve({
          kind: "executed",
          approximate: false,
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

  it("renders compileError summary with compiler log and unknown-toolchain notice when approximate is true", async () => {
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
    expect(screen.getByLabelText("Вывод компилятора")).toHaveTextContent(
      "main.cpp:3:5: error: expected ';'",
    );
    expect(
      screen.getByText("Профиль по умолчанию: компилятор контеста не распознан"),
    ).toBeInTheDocument();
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
              { id: "sample-1", expected: "1", verdict: "OK", stdout: "1", stderr: "" },
              { id: "sample-2", expected: "2", verdict: "WA", stdout: "99", stderr: "" },
              { id: "sample-3", expected: "3", verdict: "RT", stdout: "", stderr: "SIGFPE" },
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
    expect(screen.getByText("WA")).toBeInTheDocument();
    expect(screen.getByText("RT")).toBeInTheDocument();
    expect(screen.getByText("TL")).toBeInTheDocument();
    expect(screen.getByText("ML")).toBeInTheDocument();
    // First failed test (WA) is selected by default and displays the diff view.
    expect(screen.getByRole("region", { name: "Сравнение вывода" })).toBeInTheDocument();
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

    // Now opt in to checking expected output, leaving it empty ("") -> valid empty expected!
    await user.click(screen.getByRole("checkbox", { name: "Проверять ожидаемый вывод" }));
    await user.click(screen.getByRole("button", { name: "Запустить" }));

    await waitFor(() => {
      expect(screen.getByText("Пройден 0 из 1 тестов")).toBeInTheDocument();
    });
    expect(seenJobs[1]?.tests[0]?.expected).toBe("");
    app.dispose();
  });

  it("guards against double clicks and aborts via Stop button and on unmount", () => {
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

    // Two synchronous clicks in the same tick must invoke runner.run strictly once.
    act(() => {
      fireEvent.click(runButton);
      fireEvent.click(runButton);
    });
    expect(signals).toHaveLength(1);
    expect(signals[0]?.aborted).toBe(false);

    // Stop button aborts the active AbortSignal and restores idle state.
    fireEvent.click(screen.getByRole("button", { name: "Остановить" }));
    expect(signals[0]?.aborted).toBe(true);
    expect(screen.getByRole("button", { name: "Запустить" })).toBeInTheDocument();

    // Starting again and unmounting must abort the in-flight signal too.
    fireEvent.click(screen.getByRole("button", { name: "Запустить" }));
    expect(signals).toHaveLength(2);
    expect(signals[1]?.aborted).toBe(false);

    unmount();
    expect(signals[1]?.aborted).toBe(true);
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
});
