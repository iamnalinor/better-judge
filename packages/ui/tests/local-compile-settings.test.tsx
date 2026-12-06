import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  type ContestSession,
  type Language,
  languageId,
  problemId,
  type RunJob,
  type Runner,
  type RunReport,
} from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";
import { ProblemWorkspace } from "@better-judge/ui/screens";

import { buildCompileSettingsKey } from "../src/screens/workspace/compiler-settings.ts";
import {
  createMockProvider,
  createMockRouter,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
} from "./support/mock-provider.ts";

const HSE_C: Language = {
  id: languageId("1"),
  shortName: "gcc",
  name: "C GNU 4.4.3",
  toolchain: { family: "c", kind: "gcc", version: "4.4.3" },
};

const PY_LANG: Language = {
  id: languageId("2"),
  shortName: "py3",
  name: "Python 3.12",
  toolchain: { family: "python", kind: "python3", version: "3.12" },
};

const HSE_PUBLISHED = "-std=gnu99 -Werror -O2 -lm";
const SUPPORTED_FLAGS = new Set(["-std=gnu99", "-std=c11", "-Werror", "-O2", "-Wall", "-lm"]);

const createTestRunner = () => {
  const run = vi.fn<Runner["run"]>((job: RunJob): Promise<RunReport> => {
    const manual = job.compileOptions?.manual;
    const published = job.compileOptions?.published;
    const raw = manual ?? published;
    const source = manual === undefined ? "published" : "manual";
    const unsupported = (raw?.match(/\S+/gu) ?? []).filter((flag) => !SUPPORTED_FLAGS.has(flag));
    return Promise.resolve({
      kind: "executed",
      approximate: false,
      ...(raw !== undefined && { compileOptions: { source, text: raw, unsupported } }),
      tests: job.tests.map((test) => ({
        id: test.id,
        verdict: "OK",
        stdout: test.expected ?? "3\n",
        stderr: "",
        ...(test.expected !== undefined && { expected: test.expected }),
      })),
    });
  });
  const runner: Runner = {
    families: ["c", "cpp", "python"],
    run,
  };
  return { runner, run };
};

const mountWorkspace = (options?: {
  readonly published?: readonly {
    readonly languageId: ReturnType<typeof languageId>;
    readonly text: string;
  }[];
  readonly runner?: Runner;
}) => {
  const { runner, run } =
    options?.runner === undefined
      ? createTestRunner()
      : { runner: options.runner, run: vi.fn<Runner["run"]>() };
  const loadPublished = vi
    .fn<NonNullable<ContestSession["compilerOptions"]>["load"]>()
    .mockResolvedValue(options?.published ?? [{ languageId: HSE_C.id, text: HSE_PUBLISHED }]);

  const app = createContestApp({
    provider: createMockProvider(),
    instance: TEST_INSTANCE,
    runner,
  });
  const baseSession = createMockSession();
  const problem = {
    id: problemId("1"),
    shortName: "A",
    title: "A+B",
    viewable: true,
    submittable: true,
    limits: { timeMs: 1000, memoryBytes: 64 * 1024 * 1024 },
    languages: [HSE_C.id, PY_LANG.id],
    samples: [{ input: "1 2\n", expected: "3\n" }],
  };
  app.setSession({
    ...baseSession,
    status: () =>
      Promise.resolve({
        ref: TEST_CONTEST_REF,
        title: "Контест HSE",
        phase: "running",
        problems: [problem],
        languages: [HSE_C, PY_LANG],
      }),
    problem: () => Promise.resolve(problem),
    statement: () => Promise.resolve({ format: "text", body: "a + b", samples: problem.samples }),
    compilerOptions: { load: loadPublished },
  });

  const view = render(
    <ContestAppProvider app={app} router={createMockRouter()}>
      <ProblemWorkspace contestId={TEST_CONTEST_REF.contestId} problemId="1" />
    </ContestAppProvider>,
  );

  return { ...view, app, loadPublished, run, dispose: app.dispose };
};

describe("local compilation settings and reload persistence", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("lazily loads HSE published args in the single-field popover and reports applied and skipped flags", async () => {
    const user = userEvent.setup();
    const { dispose, loadPublished, run } = mountWorkspace({
      published: [{ languageId: HSE_C.id, text: `${HSE_PUBLISHED} -pipe` }],
    });

    const gear = await screen.findByRole("button", { name: "Параметры локальной компиляции" });
    expect(loadPublished).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Запустить" }));
    await waitFor(() => {
      expect(run).toHaveBeenCalledTimes(1);
    });
    expect(loadPublished).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]?.[0].compileOptions).toEqual({
      published: `${HSE_PUBLISHED} -pipe`,
    });

    expect(await screen.findByText("-pipe")).toBeVisible();

    await user.click(gear);
    const dialog = await screen.findByRole("dialog", { name: "Аргументы компилятора" });
    const input = within(dialog).getByRole("textbox", { name: "Аргументы компилятора" });
    await waitFor(() => {
      expect(input).toHaveValue(`${HSE_PUBLISHED} -pipe`);
    });
    expect(within(dialog).getByText("Только для локального запуска")).toBeVisible();
    expect(within(dialog).getByText(HSE_PUBLISHED)).toBeVisible();
    expect(within(dialog).getByText("-pipe")).toBeVisible();
    dispose();
  });

  it("persists manual override, empty fallback override, and reset across reload", async () => {
    const user = userEvent.setup();
    const storageKey = buildCompileSettingsKey(TEST_CONTEST_REF, HSE_C.id);

    const first = mountWorkspace();
    await user.click(await screen.findByRole("button", { name: "Параметры локальной компиляции" }));
    const dialog1 = await screen.findByRole("dialog", { name: "Аргументы компилятора" });
    const input1 = within(dialog1).getByRole("textbox", { name: "Аргументы компилятора" });
    await waitFor(() => {
      expect(input1).toHaveValue(HSE_PUBLISHED);
    });

    await user.clear(input1);
    await user.type(input1, "-std=c11 -O2 -static");
    expect(localStorage.getItem(storageKey)).toBe("-std=c11 -O2 -static");
    first.unmount();
    first.dispose();

    // Reload: manual override restores and runs without loading published options.
    const second = mountWorkspace();
    await user.click(await screen.findByRole("button", { name: "Запустить" }));
    await waitFor(() => {
      expect(second.run).toHaveBeenCalledTimes(1);
    });
    expect(second.loadPublished).not.toHaveBeenCalled();
    expect(second.run.mock.calls[0]?.[0].compileOptions).toEqual({
      manual: "-std=c11 -O2 -static",
    });
    expect(await screen.findByText("-static")).toBeVisible();

    // Clearing the field removes published options (empty manual string -> fallback profile flags) across reload.
    await user.click(screen.getByRole("button", { name: "Параметры локальной компиляции" }));
    const dialog2 = await screen.findByRole("dialog", { name: "Аргументы компилятора" });
    const input2 = within(dialog2).getByRole("textbox", { name: "Аргументы компилятора" });
    await user.clear(input2);
    expect(localStorage.getItem(storageKey)).toBe("");
    second.unmount();
    second.dispose();

    const third = mountWorkspace();
    await user.click(await screen.findByRole("button", { name: "Запустить" }));
    await waitFor(() => {
      expect(third.run).toHaveBeenCalledTimes(1);
    });
    expect(third.loadPublished).not.toHaveBeenCalled();
    expect(third.run.mock.calls[0]?.[0].compileOptions).toEqual({ manual: "" });

    // Reset clears localStorage and restores published profile after reload.
    await user.click(screen.getByRole("button", { name: "Параметры локальной компиляции" }));
    const dialog3 = await screen.findByRole("dialog", { name: "Аргументы компилятора" });
    await user.click(within(dialog3).getByRole("button", { name: "Сбросить" }));
    expect(localStorage.getItem(storageKey)).toBeNull();
    third.unmount();
    third.dispose();

    const fourth = mountWorkspace();
    await user.click(await screen.findByRole("button", { name: "Запустить" }));
    await waitFor(() => {
      expect(fourth.run).toHaveBeenCalledTimes(1);
    });
    expect(fourth.loadPublished).toHaveBeenCalledTimes(1);
    expect(fourth.run.mock.calls[0]?.[0].compileOptions).toEqual({ published: HSE_PUBLISHED });
    fourth.dispose();
  });

  it("falls back to the default profile automatically when the contest publishes no options for the language", async () => {
    const user = userEvent.setup();
    const { dispose, run } = mountWorkspace({ published: [] });

    await user.click(await screen.findByRole("button", { name: "Запустить" }));
    await waitFor(() => {
      expect(run).toHaveBeenCalledTimes(1);
    });
    expect(run.mock.calls[0]?.[0].compileOptions).toBeUndefined();

    await user.click(screen.getByRole("button", { name: "Параметры локальной компиляции" }));
    const dialog = await screen.findByRole("dialog", { name: "Аргументы компилятора" });
    expect(within(dialog).getByRole("textbox", { name: "Аргументы компилятора" })).toHaveValue("");
    expect(within(dialog).getByText("по умолчанию")).toBeVisible();
    dispose();
  });
});
