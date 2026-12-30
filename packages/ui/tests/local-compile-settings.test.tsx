import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  type ContestSession,
  type Language,
  languageId,
  problemId,
  providerError,
  type PublishedCompilerOptions,
  type RunJob,
  type Runner,
  type RunReport,
  type UserIdentity,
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
  TEST_USER,
} from "./support/mock-provider.ts";

const HSE_C: Language = {
  id: languageId("1"),
  shortName: "gcc",
  name: "C99 (GCC 4.4.3)",
  toolchain: { family: "c", kind: "gcc", version: "4.4.3" },
};

const HSE_CPP: Language = {
  id: languageId("3"),
  shortName: "g++",
  name: "C++17 (G++ 9.2)",
  toolchain: { family: "cpp", kind: "gcc", version: "9.2" },
};

const PY_LANG: Language = {
  id: languageId("2"),
  shortName: "py3",
  name: "Python 3.12",
  toolchain: { family: "python", kind: "python3", version: "3.12" },
};

const DEFAULT_LANGUAGES: readonly Language[] = [HSE_C, PY_LANG];

const HSE_PUBLISHED = "-std=gnu99 -Werror -O2 -lm";
const SUPPORTED_FLAGS = new Set([
  "-std=gnu99",
  "-std=c11",
  "-Werror",
  "-O2",
  "-Wall",
  "-Wswitch-default",
  "-lm",
]);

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
        stdout: test.expected ?? "3\n",
        stderr: "",
        ...(test.expected === undefined
          ? { verdict: "unchecked" as const }
          : { verdict: "OK" as const, expected: test.expected }),
      })),
    });
  });
  const runner: Runner = {
    families: ["c", "cpp", "python"],
    run,
  };
  return { runner, run };
};

const mountWorkspace = (
  options: {
    readonly published?: readonly {
      readonly languageId: ReturnType<typeof languageId>;
      readonly text: string;
    }[];
    readonly languages?: readonly Language[];
    readonly loadPublished?: NonNullable<ContestSession["compilerOptions"]>["load"];
    readonly runner?: Runner;
    readonly user?: UserIdentity;
  } = {},
) => {
  const { runner, run } =
    options.runner === undefined
      ? createTestRunner()
      : { runner: options.runner, run: vi.fn<Runner["run"]>() };
  const loadPublished =
    options.loadPublished === undefined
      ? vi
          .fn<NonNullable<ContestSession["compilerOptions"]>["load"]>()
          .mockResolvedValue(options.published ?? [{ languageId: HSE_C.id, text: HSE_PUBLISHED }])
      : vi.fn(options.loadPublished);

  const app = createContestApp({
    provider: createMockProvider(),
    instance: TEST_INSTANCE,
    runner,
  });
  const baseSession = createMockSession({ user: options.user ?? TEST_USER });
  const languages = options.languages ?? DEFAULT_LANGUAGES;
  const problem = {
    id: problemId("1"),
    shortName: "A",
    title: "A+B",
    viewable: true,
    submittable: true,
    limits: { timeMs: 1000, memoryBytes: 64 * 1024 * 1024 },
    languages: languages.map((language) => language.id),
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
        languages,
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

const openCompilerModal = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(await screen.findByRole("button", { name: "Язык: C99" }));
  await user.click(await screen.findByRole("button", { name: "Аргументы компилятора: C99" }));
  return await screen.findByRole("dialog", { name: "Флаги для локального запуска C99" });
};

describe("local compilation settings and reload persistence", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("opens the compiler modal from inside the language menu, lazily loads HSE options, warns on unsupported flags, and discards unsaved edits", async () => {
    const user = userEvent.setup();
    const unsupported =
      "-Winit-self -Wno-logical-op -Wold-style-declaration -Wold-style-definition -Wmissing-parameter-type -Wnested-externs";
    const published = `${HSE_PUBLISHED} -Wswitch-default ${unsupported}`;
    const { dispose, loadPublished, run } = mountWorkspace({
      published: [{ languageId: HSE_C.id, text: published }],
    });

    expect(await screen.findByRole("button", { name: "Язык: C99" })).toBeVisible();
    expect(screen.queryByRole("button", { name: /Аргументы компилятора/ })).not.toBeInTheDocument();
    expect(loadPublished).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Язык: C99" }));
    expect(
      screen.queryByRole("button", { name: "Аргументы компилятора: Python 3.12" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Аргументы компилятора: C99" }));
    const dialog = await screen.findByRole("dialog", { name: "Флаги для локального запуска C99" });
    const input = within(dialog).getByRole("textbox", { name: "Аргументы компилятора" });
    await waitFor(() => {
      expect(input).toHaveValue(published);
    });
    expect(within(dialog).getByRole("button", { name: "Сохранить" })).toBeVisible();
    expect(within(dialog).queryByRole("button", { name: "Сбросить" })).not.toBeInTheDocument();

    // Editing shows the subtle Reset link button right below the input.
    await user.type(input, " -O3");
    expect(within(dialog).getByRole("button", { name: "Сбросить" })).toBeVisible();
    // Closing without clicking Save discards draft edits.
    await user.click(within(dialog).getByRole("button", { name: "Закрыть" }));
    await user.click(screen.getByRole("button", { name: "Запустить" }));
    await waitFor(() => {
      expect(run).toHaveBeenCalledTimes(1);
    });
    expect(run.mock.calls[0]?.[0].compileOptions).toEqual({
      published,
    });
    dispose();
  });

  it("keeps saved flags to the participant who set them", async () => {
    const other = { id: "other", login: "other", displayName: "Другой" };
    localStorage.setItem(
      buildCompileSettingsKey(TEST_CONTEST_REF, HSE_C.id, TEST_USER.id),
      "-std=c11",
    );
    const user = userEvent.setup();
    const optionsFor = async (participant: UserIdentity) => {
      const view = mountWorkspace({ user: participant });
      await user.click(await screen.findByRole("button", { name: "Запустить" }));
      await waitFor(() => {
        expect(view.run).toHaveBeenCalledOnce();
      });
      view.unmount();
      view.dispose();
      return view.run.mock.calls[0]?.[0].compileOptions;
    };
    expect(await optionsFor(TEST_USER)).toEqual({ manual: "-std=c11" });
    expect(await optionsFor(other)).toEqual({ published: HSE_PUBLISHED });
    expect(await optionsFor(TEST_USER)).toEqual({ manual: "-std=c11" });
  });

  it("persists saved manual override, empty fallback override, and returning to published options across reload", async () => {
    const user = userEvent.setup();
    const storageKey = buildCompileSettingsKey(TEST_CONTEST_REF, HSE_C.id, TEST_USER.id);

    const first = mountWorkspace();
    const dialog1 = await openCompilerModal(user);
    const input1 = within(dialog1).getByRole("textbox", { name: "Аргументы компилятора" });
    await waitFor(() => {
      expect(input1).toHaveValue(HSE_PUBLISHED);
    });

    await user.clear(input1);
    await user.type(input1, "-std=c11 -O2 -static");
    expect(localStorage.getItem(storageKey)).toBeNull();
    await user.click(within(dialog1).getByRole("button", { name: "Сохранить" }));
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

    // Clearing the textarea and saving stores empty manual override (fallback profile) across reload.
    const dialog2 = await openCompilerModal(user);
    const input2 = within(dialog2).getByRole("textbox", { name: "Аргументы компилятора" });
    await user.clear(input2);
    await user.click(within(dialog2).getByRole("button", { name: "Сохранить" }));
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

    // Saving the published options removes the redundant override and restores published profile.
    const dialog3 = await openCompilerModal(user);
    const input3 = within(dialog3).getByRole("textbox", { name: "Аргументы компилятора" });
    await user.type(input3, HSE_PUBLISHED);
    await user.click(within(dialog3).getByRole("button", { name: "Сохранить" }));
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

    const dialog = await openCompilerModal(user);
    expect(within(dialog).getByRole("textbox", { name: "Аргументы компилятора" })).toHaveValue("");
    dispose();
  });

  it("loads published options from a loader that answers after a delay and reuses them on reopen", async () => {
    const user = userEvent.setup();
    const signalAbortedOnAnswer: boolean[] = [];
    const { dispose, loadPublished } = mountWorkspace({
      loadPublished: async (signal) => {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 25);
        });
        signalAbortedOnAnswer.push(signal?.aborted ?? false);
        return [{ languageId: HSE_C.id, text: HSE_PUBLISHED }];
      },
    });

    const dialog = await openCompilerModal(user);
    const input = within(dialog).getByRole("textbox", { name: "Аргументы компилятора" });
    await waitFor(() => {
      expect(input).toHaveValue(HSE_PUBLISHED);
    });
    expect(within(dialog).getByRole("button", { name: "Сохранить" })).toBeEnabled();
    expect(signalAbortedOnAnswer).toEqual([false]);
    expect(loadPublished).toHaveBeenCalledTimes(1);

    await user.click(within(dialog).getByRole("button", { name: "Закрыть" }));
    const reopened = await openCompilerModal(user);
    expect(within(reopened).getByRole("textbox", { name: "Аргументы компилятора" })).toHaveValue(
      HSE_PUBLISHED,
    );
    expect(loadPublished).toHaveBeenCalledTimes(1);
    dispose();
  });

  it("shows a skeleton for published options while keeping the input editable", async () => {
    const user = userEvent.setup();
    const pending = Promise.withResolvers<readonly PublishedCompilerOptions[]>();
    const { dispose } = mountWorkspace({ loadPublished: () => pending.promise });
    try {
      const dialog = within(await openCompilerModal(user));
      const input = dialog.getByRole("textbox", { name: "Аргументы компилятора" });
      const skeleton = dialog.getByRole("status", { name: "Загрузка аргументов компилятора" });
      expect(input).not.toHaveAttribute("placeholder");
      expect(input).toBeEnabled();
      expect(skeleton.querySelector("[aria-hidden=true]")).toBeVisible();
      await user.type(input, "-O2");
      expect(skeleton.querySelector("[aria-hidden=true]")).toBeNull();
      pending.resolve([{ languageId: HSE_C.id, text: HSE_PUBLISHED }]);
      await waitFor(() => {
        expect(skeleton).not.toBeInTheDocument();
      });
      expect(input).toHaveValue("-O2");
    } finally {
      pending.resolve([]);
      dispose();
    }
  });

  it("does not save an untouched field as an override when published options fail to load", async () => {
    const user = userEvent.setup();
    const storageKey = buildCompileSettingsKey(TEST_CONTEST_REF, HSE_C.id, TEST_USER.id);
    const { dispose } = mountWorkspace({
      loadPublished: () =>
        Promise.reject(providerError({ kind: "offline", retryable: true }, null)),
    });

    const dialog = await openCompilerModal(user);
    expect(await within(dialog).findByText("Нет связи с сервером")).toBeVisible();
    const save = within(dialog).getByRole("button", { name: "Сохранить" });
    const input = within(dialog).getByRole("textbox", { name: "Аргументы компилятора" });
    expect(save).toBeDisabled();

    // A deliberate edit is still a valid override.
    await user.type(input, "-O2");
    expect(save).toBeEnabled();
    await user.click(save);
    expect(localStorage.getItem(storageKey)).toBe("-O2");
    dispose();
  });

  it("returns at once to loaded options after another language was closed before its answer", async () => {
    const user = userEvent.setup();
    const CPP_PUBLISHED = "-std=c++17 -O2";
    const answers: ReturnType<typeof Promise.withResolvers<readonly PublishedCompilerOptions[]>>[] =
      [];
    const signals: (AbortSignal | undefined)[] = [];
    const { dispose, loadPublished } = mountWorkspace({
      languages: [HSE_C, HSE_CPP, PY_LANG],
      loadPublished: (signal) => {
        signals.push(signal);
        const answer = Promise.withResolvers<readonly PublishedCompilerOptions[]>();
        answers.push(answer);
        return answer.promise;
      },
    });

    const openSettings = async (label: string): Promise<HTMLElement> => {
      await user.click(await screen.findByRole("button", { name: "Язык: C99" }));
      await user.click(
        await screen.findByRole("button", { name: `Аргументы компилятора: ${label}` }),
      );
      return await screen.findByRole("dialog", { name: `Флаги для локального запуска ${label}` });
    };
    const optionsOf = (dialog: HTMLElement): HTMLTextAreaElement =>
      within(dialog).getByRole<HTMLTextAreaElement>("textbox", { name: "Аргументы компилятора" });

    // C99 loads once and is remembered.
    const cDialog = await openSettings("C99");
    expect(optionsOf(cDialog)).toHaveValue("");
    expect(within(cDialog).getByRole("button", { name: "Сохранить" })).toBeDisabled();
    answers[0]?.resolve([{ languageId: HSE_C.id, text: HSE_PUBLISHED }]);
    await waitFor(() => {
      expect(optionsOf(cDialog)).toHaveValue(HSE_PUBLISHED);
    });
    await user.click(within(cDialog).getByRole("button", { name: "Закрыть" }));

    // C++17 is opened and closed before its answer arrives.
    const cppDialog = await openSettings("C++17");
    await waitFor(() => {
      expect(answers).toHaveLength(2);
    });
    expect(optionsOf(cppDialog)).toHaveValue("");
    await user.click(within(cppDialog).getByRole("button", { name: "Закрыть" }));
    expect(signals[1]?.aborted).toBe(true);

    // The cancelled C++17 answer arrives after the dialog was closed and is dropped.
    answers[1]?.resolve([{ languageId: HSE_CPP.id, text: CPP_PUBLISHED }]);

    // Back on C99 the remembered options are shown immediately, with no new request.
    const reopenedC = await openSettings("C99");
    expect(optionsOf(reopenedC)).toHaveValue(HSE_PUBLISHED);
    expect(within(reopenedC).getByRole("button", { name: "Сохранить" })).toBeEnabled();
    expect(loadPublished).toHaveBeenCalledTimes(2);
    await user.click(within(reopenedC).getByRole("button", { name: "Закрыть" }));

    // A language whose request was cancelled is asked again when it is reopened.
    const reopenedCpp = await openSettings("C++17");
    await waitFor(() => {
      expect(answers).toHaveLength(3);
    });
    expect(optionsOf(reopenedCpp)).toHaveValue("");
    answers[2]?.resolve([{ languageId: HSE_CPP.id, text: CPP_PUBLISHED }]);
    await waitFor(() => {
      expect(optionsOf(reopenedCpp)).toHaveValue(CPP_PUBLISHED);
    });
    expect(loadPublished).toHaveBeenCalledTimes(3);
    dispose();
  });
});
