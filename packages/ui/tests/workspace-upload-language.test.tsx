import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLayoutEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ProblemWorkspaceProps, WorkspaceEditorSlotProps } from "@better-judge/ui/screens";

import {
  type ContestSession,
  type Language,
  languageId,
  type ProblemDetails,
  problemId,
  runId,
  type Runner,
  type RunReport,
} from "@better-judge/contract";

import {
  buildDraftKey,
  loadProblemDraft,
  saveProblemDraft,
  starterTemplate,
} from "../src/screens/workspace/drafts.ts";
import {
  detectLanguageFamily,
  resolveUploadLanguage,
} from "../src/screens/workspace/language-detect.ts";
import { createMockSession, TEST_CONTEST_REF, TEST_USER } from "./support/mock-provider.ts";
import { mountWorkspace, problem, trackStatementScroll } from "./support/submission-workspace.tsx";
import { renderedToasts } from "./support/toasts.ts";

// Keep the editable textarea in jsdom. Monaco requires browser canvas and clipboard APIs.
vi.mock("../src/editor/monaco-loader.ts", () => ({
  loadMonaco: () => Promise.withResolvers<never>().promise,
}));

const GCC: Language = {
  id: languageId("2"),
  shortName: "gcc",
  name: "GNU C",
  toolchain: { family: "c", kind: "gcc" },
};
const GPP: Language = {
  id: languageId("3"),
  shortName: "g++",
  name: "GNU C++",
  toolchain: { family: "cpp", kind: "gcc" },
};
const PYTHON3: Language = {
  id: languageId("23"),
  shortName: "python3",
  name: "Python 3",
  toolchain: { family: "python", kind: "python" },
};
const LANGUAGES: readonly Language[] = [GCC, GPP, PYTHON3];
const PYTHON = "print(sum(map(int, input().split())))\n";
const CPP = "#include <iostream>\nint main() {}\n";
const RUST = "fn main() {}\n";

const first: ProblemDetails = { ...problem, languages: LANGUAGES.map(({ id }) => id) };
const second: ProblemDetails = { ...first, id: problemId("2"), shortName: "B", title: "Sum" };

type SlowWorkspaceOptions = {
  readonly languages?: readonly Language[];
  readonly renderEditor?: ProblemWorkspaceProps["renderEditor"];
  readonly runner?: Runner;
  readonly strict?: boolean;
};

/** A workspace whose problems, and so their language lists, answer only when told to. */
const openSlowWorkspace = async (options?: SlowWorkspaceOptions) => {
  const languages = options?.languages ?? LANGUAGES;
  const problemLanguages = languages.map(({ id }) => id);
  const problemFirst: ProblemDetails = { ...first, languages: problemLanguages };
  const problemSecond: ProblemDetails = { ...second, languages: problemLanguages };
  const problemList = [problemFirst, problemSecond];
  const gates = new Map(problemList.map(({ id }) => [id, Promise.withResolvers<undefined>()]));
  const base = createMockSession();
  const status = await base.status();
  const submit = vi.fn<ContestSession["submit"]>().mockResolvedValue({ runId: runId("7") });
  const session: ContestSession = {
    ...base,
    problem: async (id) => {
      await gates.get(id)?.promise;
      return id === problemSecond.id ? problemSecond : problemFirst;
    },
    status: () => Promise.resolve({ ...status, problems: problemList, languages }),
    submit,
  };
  const { app, unmount } = mountWorkspace(session, {
    ...(options?.renderEditor !== undefined && { renderEditor: options.renderEditor }),
    ...(options?.runner !== undefined && { runner: options.runner }),
    ...(options?.strict !== undefined && { strict: options.strict }),
  });
  const user = userEvent.setup();
  return {
    app,
    session,
    submit,
    user,
    close: () => {
      unmount();
      app.dispose();
    },
    deliverLanguages: async (id = first.id) => {
      await act(async () => {
        gates.get(id)?.resolve(undefined);
        await gates.get(id)?.promise;
      });
      await screen.findByRole("button", { name: /^Язык:/u });
    },
    openProblem: async (name: RegExp) => {
      await user.click(await screen.findByRole("button", { name }));
    },
    notes: () => renderedToasts(app.toasts).map(({ title }) => title),
    refreshStatus: async () => {
      await act(async () => {
        await app.queryClient.invalidateQueries();
      });
    },
    pickLanguage: async (name: RegExp) => {
      await user.click(screen.getByRole("button", { name: /^Язык:/u }));
      await user.click(screen.getByRole("option", { name }));
    },
    startRead: async (name: string) => {
      const file = new File([], name);
      const reading = Promise.withResolvers<string>();
      const text = vi.spyOn(file, "text").mockReturnValue(reading.promise);
      await user.upload(await screen.findByLabelText("Загрузить файл"), file);
      expect(text).toHaveBeenCalledOnce();
      return {
        finish: async (content: string) => {
          await act(async () => {
            reading.resolve(content);
            await reading.promise;
          });
        },
        fail: async () => {
          await act(async () => {
            reading.reject(new DOMException("I/O error", "NotReadableError"));
            await expect(reading.promise).rejects.toMatchObject({ name: "NotReadableError" });
          });
        },
      };
    },
    upload: async (name: string, content: string) => {
      await user.upload(await screen.findByLabelText("Загрузить файл"), new File([content], name));
      await waitFor(() => {
        expect(screen.getByRole("textbox", { name: "Редактор кода" })).toHaveValue(content);
      });
    },
    send: async () => {
      trackStatementScroll();
      await user.click(screen.getByRole("button", { name: "Отправить" }));
    },
  };
};

const languageButton = () => screen.queryByRole("button", { name: /^Язык:/u });

const RecordingEditor = ({
  onRecord,
  onSubmitChange,
  props,
}: {
  readonly onRecord: (entry: {
    readonly code: string;
    readonly language: string | undefined;
  }) => void;
  readonly onSubmitChange?: (submit: (() => void) | undefined) => void;
  readonly props: WorkspaceEditorSlotProps;
}) => {
  useLayoutEffect(() => {
    onRecord({ code: props.value, language: props.language?.shortName });
    onSubmitChange?.(props.onSubmit);
  });
  return (
    <textarea
      aria-label="Редактор кода"
      onChange={(event) => {
        props.onChange(event.target.value);
      }}
      value={props.value}
    />
  );
};

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("a file uploaded before the language list", () => {
  it.each([
    { file: "solution.py", content: PYTHON, id: "23", label: "Python 3" },
    { file: "solution.cpp", content: CPP, id: "3", label: "GNU C++" },
  ])("submits $file as $label once the list arrives", async ({ content, file, id, label }) => {
    const page = await openSlowWorkspace();
    await page.upload(file, content);

    expect(languageButton()).toBeNull();
    expect(screen.getByRole("button", { name: "Отправить" })).toBeDisabled();
    await page.user.keyboard("{Control>}{Shift>}{Enter}{/Shift}{/Control}");
    expect(page.submit).not.toHaveBeenCalled();

    await page.deliverLanguages();
    expect(languageButton()).toHaveAccessibleName(`Язык: ${label}`);
    await page.send();
    expect(page.submit).toHaveBeenCalledExactlyOnceWith(
      { problemId: first.id, languageId: id, source: content },
      undefined,
    );
    expect(page.notes()).toEqual([`Язык переключён на ${label}`]);
    page.close();
  });

  it("prefers the file's language to the one saved in the draft", async () => {
    saveProblemDraft(buildDraftKey(TEST_CONTEST_REF, first.id, TEST_USER.id), {
      code: CPP,
      languageId: languageId("3"),
    });
    const page = await openSlowWorkspace();
    await page.upload("solution.py", PYTHON);
    await page.deliverLanguages();
    expect(languageButton()).toHaveAccessibleName("Язык: Python 3");
    page.close();
  });

  it("keeps a language picked by hand after the upload", async () => {
    const page = await openSlowWorkspace();
    await page.upload("solution.py", PYTHON);
    await page.deliverLanguages();
    await page.pickLanguage(/GNU C\+\+/u);
    await page.refreshStatus();

    expect(languageButton()).toHaveAccessibleName("Язык: GNU C++");
    await page.send();
    expect(page.submit).toHaveBeenCalledExactlyOnceWith(
      { problemId: first.id, languageId: "3", source: PYTHON },
      undefined,
    );
    page.close();
  });

  it("leaves the usual language for an unknown extension", async () => {
    const page = await openSlowWorkspace();
    await page.upload("solution.rs", RUST);
    await page.deliverLanguages();
    expect(languageButton()).toHaveAccessibleName("Язык: GNU C");
    expect(page.notes()).toEqual([]);
    page.close();
  });

  it("clears an earlier pending family when replaced by an unknown extension", async () => {
    const page = await openSlowWorkspace();
    await page.upload("a.py", PYTHON);
    await page.upload("b.rs", RUST);

    expect(loadProblemDraft(buildDraftKey(TEST_CONTEST_REF, first.id, TEST_USER.id))).toEqual({
      code: RUST,
    });

    await page.deliverLanguages();
    expect(languageButton()).toHaveAccessibleName("Язык: GNU C");
    expect(page.notes()).toEqual([]);
    await page.send();
    expect(page.submit).toHaveBeenCalledExactlyOnceWith(
      { problemId: first.id, languageId: "2", source: RUST },
      undefined,
    );
    page.close();
  });

  it("replaces an earlier pending family with a later known upload and keeps manual edits", async () => {
    const page = await openSlowWorkspace();
    await page.upload("a.py", PYTHON);
    await page.upload("b.cpp", CPP);
    const edited = `${CPP}// edited\n`;
    fireEvent.change(screen.getByRole("textbox", { name: "Редактор кода" }), {
      target: { value: edited },
    });

    await page.deliverLanguages();
    expect(languageButton()).toHaveAccessibleName("Язык: GNU C++");
    expect(page.notes()).toEqual(["Язык переключён на GNU C++"]);
    await page.send();
    expect(page.submit).toHaveBeenCalledExactlyOnceWith(
      { problemId: first.id, languageId: "3", source: edited },
      undefined,
    );
    page.close();
  });

  it("applies the language only to the problem the file was uploaded for", async () => {
    const page = await openSlowWorkspace();
    await page.upload("solution.py", PYTHON);
    await page.openProblem(/Sum/u);
    await page.deliverLanguages(second.id);
    expect(languageButton()).toHaveAccessibleName("Язык: GNU C");
    expect(page.notes()).toEqual([]);

    await page.openProblem(/A\+B/u);
    await page.deliverLanguages();
    expect(languageButton()).toHaveAccessibleName("Язык: Python 3");
    expect(screen.getByRole("textbox", { name: "Редактор кода" })).toHaveValue(PYTHON);
    page.close();
  });

  it("blocks submission while reading a file and submits the file once ready", async () => {
    let editorSubmit: (() => void) | undefined;
    const page = await openSlowWorkspace({
      renderEditor: (props) => (
        <RecordingEditor
          onRecord={() => undefined}
          onSubmitChange={(submit) => {
            editorSubmit = submit;
          }}
          props={props}
        />
      ),
    });
    const reading = await page.startRead("solution.py");
    await page.deliverLanguages();

    expect(screen.getByRole("button", { name: "Отправить" })).toBeDisabled();
    await page.user.keyboard("{Control>}{Shift>}{Enter}{/Shift}{/Control}");
    act(() => {
      editorSubmit?.();
    });
    expect(page.submit).not.toHaveBeenCalled();

    await reading.finish(PYTHON);
    expect(languageButton()).toHaveAccessibleName("Язык: Python 3");
    expect(screen.getByRole("button", { name: "Отправить" })).toBeEnabled();
    await page.send();
    expect(page.submit).toHaveBeenCalledExactlyOnceWith(
      { problemId: first.id, languageId: "23", source: PYTHON },
      undefined,
    );
    page.close();
  });

  it("drops a slow read when the problem changes", async () => {
    const page = await openSlowWorkspace();
    await page.deliverLanguages();
    const reading = await page.startRead("slow.py");
    expect(screen.getByRole("button", { name: "Отправить" })).toBeDisabled();

    await page.openProblem(/Sum/u);
    await page.deliverLanguages(second.id);
    expect(screen.getByRole("button", { name: "Отправить" })).toBeEnabled();
    await reading.finish(PYTHON);
    expect(screen.getByRole("textbox", { name: "Редактор кода" })).toHaveValue(
      starterTemplate(GCC),
    );
    expect(loadProblemDraft(buildDraftKey(TEST_CONTEST_REF, second.id, TEST_USER.id))).toBeNull();

    await page.openProblem(/A\+B/u);
    expect(screen.getByRole("textbox", { name: "Редактор кода" })).toHaveValue(
      starterTemplate(GCC),
    );
    expect(languageButton()).toHaveAccessibleName("Язык: GNU C");
    expect(screen.getByRole("button", { name: "Отправить" })).toBeEnabled();
    expect(page.notes()).toEqual([]);
    expect(loadProblemDraft(buildDraftKey(TEST_CONTEST_REF, first.id, TEST_USER.id))).toBeNull();
    page.close();
  });

  it.each(["first", "last"])(
    "keeps the newer file when the older read finishes %s",
    async (order) => {
      const page = await openSlowWorkspace();
      await page.deliverLanguages();
      const older = await page.startRead("older.py");
      const newer = await page.startRead("newer.cpp");

      const isOlderFirst = order === "first";
      await (isOlderFirst ? older.finish(PYTHON) : newer.finish(CPP));
      expect(screen.getByRole("button", { name: "Отправить" })).toHaveProperty(
        "disabled",
        isOlderFirst,
      );
      expect(screen.getByRole("textbox", { name: "Редактор кода" })).toHaveValue(
        isOlderFirst ? starterTemplate(GCC) : CPP,
      );

      await (isOlderFirst ? newer.finish(CPP) : older.finish(PYTHON));
      expect(screen.getByRole("textbox", { name: "Редактор кода" })).toHaveValue(CPP);
      expect(languageButton()).toHaveAccessibleName("Язык: GNU C++");
      expect(screen.getByRole("button", { name: "Отправить" })).toBeEnabled();
      expect(page.notes()).toEqual(["Язык переключён на GNU C++"]);
      page.close();
    },
  );

  it("does not report a read that fails after the workspace is closed", async () => {
    const page = await openSlowWorkspace();
    await page.deliverLanguages();
    const reading = await page.startRead("broken.py");
    page.close();
    await reading.fail();
    expect(page.notes()).toEqual([]);
  });

  it("re-enables submission when reading a file fails", async () => {
    const page = await openSlowWorkspace();
    await page.deliverLanguages();
    const alert = vi.spyOn(globalThis, "alert").mockImplementation(() => undefined);
    const reading = await page.startRead("broken.py");
    expect(screen.getByRole("button", { name: "Отправить" })).toBeDisabled();
    await reading.fail();
    expect(alert).not.toHaveBeenCalled();
    expect(page.notes()).toEqual([
      "Не удалось прочитать файл broken.py. NotReadableError: I/O error",
    ]);
    expect(screen.getByRole("button", { name: "Отправить" })).toBeEnabled();
    page.close();
  });

  it("keeps a manual language choice made while a file is still being read", async () => {
    const page = await openSlowWorkspace();
    const reading = await page.startRead("solution.py");
    await page.deliverLanguages();
    await page.pickLanguage(/GNU C\+\+/u);

    await reading.finish(PYTHON);
    expect(screen.getByRole("textbox", { name: "Редактор кода" })).toHaveValue(PYTHON);
    expect(languageButton()).toHaveAccessibleName("Язык: GNU C++");
    expect(page.notes()).toEqual([]);
    await page.send();
    expect(page.submit).toHaveBeenCalledExactlyOnceWith(
      { problemId: first.id, languageId: "3", source: PYTHON },
      undefined,
    );
    page.close();
  });

  it("cancels a pending file read if the user edits code before it finishes", async () => {
    const page = await openSlowWorkspace();
    const reading = await page.startRead("solution.py");
    await page.deliverLanguages();

    const notice = "Файл не вставлен: вы начали менять код";
    fireEvent.change(screen.getByRole("textbox", { name: "Редактор кода" }), {
      target: { value: "int" },
    });
    expect(page.notes()).toEqual([notice]);
    const typed = "int main(void) { return 42; }\n";
    fireEvent.change(screen.getByRole("textbox", { name: "Редактор кода" }), {
      target: { value: typed },
    });
    expect(screen.getByRole("button", { name: "Отправить" })).toBeEnabled();

    await reading.finish(PYTHON);
    expect(screen.getByRole("textbox", { name: "Редактор кода" })).toHaveValue(typed);
    expect(languageButton()).toHaveAccessibleName("Язык: GNU C");
    expect(page.notes()).toEqual([notice]);
    page.close();
  });

  it("matches a language by sourceExtension when toolchain is omitted without enabling local run", async () => {
    const languagesWithoutToolchain: readonly Language[] = [
      GCC,
      {
        id: languageId("23"),
        shortName: "py3",
        name: "py3",
        sourceExtension: ".py",
      },
    ];
    const runner: Runner = {
      families: ["c", "cpp", "python"],
      run: vi.fn(),
    };
    const page = await openSlowWorkspace({ languages: languagesWithoutToolchain, runner });
    await page.upload("solution.py", PYTHON);
    await page.deliverLanguages();

    expect(languageButton()).toHaveAccessibleName("Язык: Python 3");
    expect(page.notes()).toEqual(["Язык переключён на Python 3"]);
    expect(screen.queryByRole("button", { name: "Запустить" })).toBeNull();
    await page.send();
    expect(page.submit).toHaveBeenCalledExactlyOnceWith(
      { problemId: first.id, languageId: "23", source: PYTHON },
      undefined,
    );
    page.close();
  });

  it("pins the matched language id even when it is already first in the list", async () => {
    const pythonFirst: readonly Language[] = [PYTHON3, GCC];
    const firstPage = await openSlowWorkspace({ languages: pythonFirst });
    await firstPage.upload("solution.py", PYTHON);
    await firstPage.deliverLanguages();

    expect(languageButton()).toHaveAccessibleName("Язык: Python 3");
    expect(firstPage.notes()).toEqual([]);
    expect(loadProblemDraft(buildDraftKey(TEST_CONTEST_REF, first.id, TEST_USER.id))).toEqual({
      code: PYTHON,
      languageId: languageId("23"),
    });
    firstPage.close();

    const reopened = await openSlowWorkspace({ languages: LANGUAGES });
    await reopened.deliverLanguages();
    expect(languageButton()).toHaveAccessibleName("Язык: Python 3");
    expect(reopened.notes()).toEqual([]);
    reopened.close();
  });

  it("keeps the selected compiler within the same family without a toast", async () => {
    const withClang: readonly Language[] = [
      ...LANGUAGES,
      {
        id: languageId("4"),
        shortName: "clang++",
        name: "Clang C++",
        toolchain: { family: "cpp", kind: "clang" },
      },
    ];
    const page = await openSlowWorkspace({ languages: withClang });
    await page.deliverLanguages();
    await page.pickLanguage(/Clang C\+\+/u);
    await page.upload("solution.cpp", CPP);

    expect(languageButton()).toHaveAccessibleName("Язык: Clang C++");
    expect(page.notes()).toEqual([]);
    page.close();
  });

  it("restores a pending upload across a full reopen and never renders the default language with it", async () => {
    const firstPage = await openSlowWorkspace();
    await firstPage.upload("solution.py", PYTHON);
    firstPage.close();

    const committed: { readonly code: string; readonly language: string | undefined }[] = [];
    const reopened = await openSlowWorkspace({
      renderEditor: (props) => (
        <RecordingEditor
          onRecord={(entry) => {
            committed.push(entry);
          }}
          props={props}
        />
      ),
    });
    await reopened.deliverLanguages();

    expect(languageButton()).toHaveAccessibleName("Язык: Python 3");
    expect(screen.getByRole("textbox", { name: "Редактор кода" })).toHaveValue(PYTHON);
    expect(reopened.notes()).toEqual(["Язык переключён на Python 3"]);
    expect(committed).not.toContainEqual({ code: PYTHON, language: "gcc" });
    await reopened.send();
    expect(reopened.submit).toHaveBeenCalledExactlyOnceWith(
      { problemId: first.id, languageId: "23", source: PYTHON },
      undefined,
    );
    reopened.close();

    const settledAgain = await openSlowWorkspace();
    await settledAgain.deliverLanguages();
    expect(languageButton()).toHaveAccessibleName("Язык: Python 3");
    expect(screen.getByRole("textbox", { name: "Редактор кода" })).toHaveValue(PYTHON);
    expect(settledAgain.notes()).toEqual([]);
    settledAgain.close();
  });

  it("keeps unsaved edits across problem switches when localStorage writes fail and clears them on logout", async () => {
    const draftKey = buildDraftKey(TEST_CONTEST_REF, first.id, TEST_USER.id);
    saveProblemDraft(draftKey, { code: CPP, languageId: languageId("3") });

    const page = await openSlowWorkspace();
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    });

    await page.upload("solution.py", PYTHON);
    await page.openProblem(/Sum/u);
    await page.openProblem(/A\+B/u);
    expect(screen.getByRole("textbox", { name: "Редактор кода" })).toHaveValue(PYTHON);

    await page.deliverLanguages();
    expect(languageButton()).toHaveAccessibleName("Язык: Python 3");
    expect(loadProblemDraft(draftKey)).toEqual({ code: CPP, languageId: languageId("3") });

    setItemSpy.mockRestore();
    const recovered = `${PYTHON}# saved\n`;
    fireEvent.change(screen.getByRole("textbox", { name: "Редактор кода" }), {
      target: { value: recovered },
    });
    expect(loadProblemDraft(draftKey)).toEqual({
      code: recovered,
      languageId: languageId("23"),
    });

    const failingAgain = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Редактор кода" }), {
      target: { value: `${recovered}# unsaved\n` },
    });
    await act(async () => {
      await page.app.logout(TEST_CONTEST_REF);
    });
    failingAgain.mockRestore();
    expect(
      page.app.queryClient.getQueryData([
        "bj",
        "contest",
        TEST_CONTEST_REF.instance.origin,
        TEST_CONTEST_REF.instance.entryPath,
        TEST_CONTEST_REF.contestId,
        "unsavedDrafts",
      ]),
    ).toBeUndefined();
    page.close();

    const afterLogout = await openSlowWorkspace();
    await afterLogout.deliverLanguages();
    expect(screen.getByRole("textbox", { name: "Редактор кода" })).toHaveValue(recovered);
    expect(languageButton()).toHaveAccessibleName("Язык: Python 3");
    afterLogout.close();
  });

  it("writes drafts once per edit in StrictMode and preserves an edit across an immediate switch", async () => {
    const draftKey = buildDraftKey(TEST_CONTEST_REF, first.id, TEST_USER.id);
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    const page = await openSlowWorkspace({ strict: true });
    await page.deliverLanguages();
    const draftWrites = () => setItemSpy.mock.calls.filter(([key]) => key === draftKey).length;
    expect(draftWrites()).toBe(0);

    const edited = "int main(void) { return 7; }\n";
    fireEvent.change(screen.getByRole("textbox", { name: "Редактор кода" }), {
      target: { value: edited },
    });
    expect(draftWrites()).toBe(1);

    const secondEdit = "int main(void) { return 8; }\n";
    const editor = screen.getByRole("textbox", { name: "Редактор кода" });
    const sumButton = screen.getByRole("button", { name: /Sum/u });
    act(() => {
      fireEvent.change(editor, { target: { value: secondEdit } });
      fireEvent.click(sumButton);
    });
    await page.openProblem(/A\+B/u);
    expect(screen.getByRole("textbox", { name: "Редактор кода" })).toHaveValue(secondEdit);
    expect(loadProblemDraft(draftKey)?.code).toBe(secondEdit);
    page.close();
  });
});

it("switches the language at once when the list is already here", async () => {
  const page = await openSlowWorkspace();
  await page.deliverLanguages();
  await page.upload("solution.py", PYTHON);
  expect(languageButton()).toHaveAccessibleName("Язык: Python 3");
  expect(page.notes()).toEqual(["Язык переключён на Python 3"]);
  page.close();
});

const switched = "Язык переключён на Python 3";
it.each([
  { state: "running", aborted: true, notes: [`${switched}. Запуск остановлен`] },
  { state: "finished", aborted: false, notes: [switched] },
  { state: "stopped", aborted: true, notes: [switched] },
  { state: "same language", aborted: false, notes: [] },
])(
  "reports an upload cancellation only when the file stops a run ($state)",
  async ({ state, aborted, notes }) => {
    const job = Promise.withResolvers<RunReport>();
    const run = vi.fn<Runner["run"]>(() => job.promise);
    const page = await openSlowWorkspace({
      languages: [GPP, PYTHON3],
      runner: { families: ["cpp", "python"], run },
    });
    await page.deliverLanguages();
    await page.user.click(screen.getByRole("button", { name: "Добавить тест" }));
    await page.user.click(screen.getByRole("button", { name: "Запустить" }));
    const signal = run.mock.calls[0]?.[1];
    expect(signal?.aborted).toBe(false);
    const isSame = state === "same language";
    const reading = await page.startRead(isSame ? "answer.cpp" : "answer.py");
    expect(page.notes()).toEqual([]);
    if (state === "finished") {
      await act(async () => {
        job.resolve({ kind: "executed", approximate: false, tests: [] });
        await job.promise;
      });
    } else if (state === "stopped") {
      await page.user.click(screen.getByRole("button", { name: "Остановить" }));
    }
    const source = isSame ? CPP : PYTHON;
    await reading.finish(source);
    expect(signal?.aborted).toBe(aborted);
    expect(page.notes()).toEqual(notes);
    expect(screen.getByRole("textbox", { name: "Редактор кода" })).toHaveValue(source);
    expect(languageButton()).toHaveAccessibleName(isSame ? "Язык: GNU C++" : "Язык: Python 3");
    page.close();
  },
);

it.each([
  { file: "replace.py", source: PYTHON, aborted: false, language: "Python 3", notes: [] },
  {
    file: "replace.cpp",
    source: CPP,
    aborted: true,
    language: "GNU C++",
    notes: ["Язык переключён на GNU C++. Запуск остановлен"],
  },
])(
  "compares a second file with the language on screen before the first file is settled ($file)",
  async ({ file, source, aborted, language, notes }) => {
    const run = vi.fn<Runner["run"]>(() => Promise.withResolvers<RunReport>().promise);
    const page = await openSlowWorkspace({
      languages: [GPP, PYTHON3],
      runner: { families: ["cpp", "python"], run },
    });
    await page.upload("first.py", "print(1)\n");
    const reading = await page.startRead(file);
    await page.deliverLanguages();
    expect(languageButton()).toHaveAccessibleName("Язык: Python 3");
    await page.user.click(screen.getByRole("button", { name: "Добавить тест" }));
    await page.user.click(screen.getByRole("button", { name: "Запустить" }));
    const signal = run.mock.calls[0]?.[1];
    expect(signal?.aborted).toBe(false);
    await reading.finish(source);
    expect(signal?.aborted).toBe(aborted);
    expect(page.notes()).toEqual(notes);
    expect(languageButton()).toHaveAccessibleName(`Язык: ${language}`);
    page.close();
  },
);

it("advertises all detectable file extensions in the upload file filter", async () => {
  const page = await openSlowWorkspace();
  const input = await screen.findByLabelText("Загрузить файл");
  const accepted = (input.getAttribute("accept") ?? "").split(",");
  for (const ext of [".c", ".cpp", ".cc", ".cxx", ".hpp", ".hh", ".py", ".pyw", ".h", ".txt"]) {
    expect(accepted).toContain(ext);
  }
  page.close();
});

describe("detectLanguageFamily and resolveUploadLanguage", () => {
  it("ignores names without an extension and inherited object keys", () => {
    expect(detectLanguageFamily("py", "")).toBeNull();
    expect(detectLanguageFamily("h", 'printf("hi");')).toBeNull();
    expect(detectLanguageFamily("x.constructor", "")).toBeNull();
    expect(detectLanguageFamily("x.toString", "")).toBeNull();
    expect(detectLanguageFamily("solution.pyw", "")).toBe("python");
    expect(detectLanguageFamily("header.hh", "")).toBe("cpp");
    expect(detectLanguageFamily("header.h", "#include <vector>")).toBe("cpp");
    expect(detectLanguageFamily("notes.txt", "def solve():\n    pass")).toBe("python");
  });

  it("distinguishes matched, switched, unavailable, and sourceExtension fallback", () => {
    const pyNoToolchain: Language = {
      id: languageId("23"),
      shortName: "py3",
      name: "py3",
      sourceExtension: ".py",
    };
    const headerNoToolchain: Language = {
      id: languageId("9"),
      shortName: "hdr",
      name: "Header",
      sourceExtension: ".h",
    };
    const protoNoToolchain: Language = {
      id: languageId("10"),
      shortName: "weird",
      name: "Weird",
      sourceExtension: ".constructor",
    };

    expect(resolveUploadLanguage([GCC, pyNoToolchain], GCC, "python")).toEqual({
      kind: "switched",
      language: pyNoToolchain,
    });
    expect(resolveUploadLanguage([GCC, pyNoToolchain], pyNoToolchain, "python")).toEqual({
      kind: "matched",
      language: pyNoToolchain,
    });
    expect(resolveUploadLanguage([GCC, headerNoToolchain, protoNoToolchain], GCC, "cpp")).toEqual({
      kind: "unavailable",
    });
    expect(resolveUploadLanguage(LANGUAGES, GCC, null)).toEqual({ kind: "none" });
  });
});

it.each(["file", "typing"])(
  "keeps a starter copied by %s after language changes and reload",
  async (source) => {
    const page = await openSlowWorkspace();
    await page.deliverLanguages();
    const code = starterTemplate(PYTHON3);
    if (source === "file") {
      await page.upload("solution.py", code);
    } else {
      fireEvent.change(screen.getByRole("textbox", { name: "Редактор кода" }), {
        target: { value: code },
      });
    }
    page.close();
    const reopened = await openSlowWorkspace();
    await reopened.deliverLanguages();
    await reopened.pickLanguage(/GNU C\+\+/u);
    expect(screen.getByRole("textbox", { name: "Редактор кода" })).toHaveValue(code);
    reopened.close();
  },
);

it("changes an untouched automatic starter even after reload", async () => {
  const page = await openSlowWorkspace();
  await page.deliverLanguages();
  await page.pickLanguage(/GNU C\+\+/u);
  page.close();
  const reopened = await openSlowWorkspace();
  await reopened.deliverLanguages();
  await reopened.pickLanguage(/Python 3/u);
  expect(screen.getByRole("textbox", { name: "Редактор кода" })).toHaveValue(
    starterTemplate(PYTHON3),
  );
  reopened.close();
});

it("warns without blocking submission when an uploaded file uses an unavailable language", async () => {
  const immediate = await openSlowWorkspace({ languages: [GPP] });
  await immediate.deliverLanguages();
  await immediate.upload("solution.py", PYTHON);
  expect(languageButton()).toHaveAccessibleName("Язык: GNU C++");
  expect(immediate.notes()).toEqual(["Python недоступен в этой задаче. Выбран GNU C++"]);
  expect(screen.getByRole("button", { name: "Отправить" })).toBeEnabled();
  await immediate.send();
  expect(immediate.submit).toHaveBeenCalledExactlyOnceWith(
    { problemId: first.id, languageId: "3", source: PYTHON },
    undefined,
  );
  immediate.close();

  const delayed = await openSlowWorkspace({ languages: [GPP] });
  await delayed.upload("solution.py", PYTHON);
  await delayed.deliverLanguages();
  expect(languageButton()).toHaveAccessibleName("Язык: GNU C++");
  expect(delayed.notes()).toEqual(["Python недоступен в этой задаче. Выбран GNU C++"]);
  expect(screen.getByRole("button", { name: "Отправить" })).toBeEnabled();
  delayed.close();
});

it("reports when a manual language switch stops an active run and stays quiet otherwise", async () => {
  const job = Promise.withResolvers<RunReport>();
  const run = vi.fn<Runner["run"]>(() => job.promise);
  const page = await openSlowWorkspace({
    languages: [GPP, PYTHON3],
    runner: { families: ["cpp", "python"], run },
  });
  await page.deliverLanguages();
  await page.user.click(screen.getByRole("button", { name: "Добавить тест" }));
  await page.user.click(screen.getByRole("button", { name: "Запустить" }));
  const firstSignal = run.mock.calls[0]?.[1];
  expect(firstSignal?.aborted).toBe(false);

  await page.pickLanguage(/GNU C\+\+/u);
  expect(firstSignal?.aborted).toBe(false);
  expect(page.notes()).toEqual([]);

  await page.pickLanguage(/Python 3/u);
  expect(firstSignal?.aborted).toBe(true);
  expect(page.notes()).toEqual(["Запуск остановлен"]);

  await page.pickLanguage(/GNU C\+\+/u);
  expect(page.notes()).toEqual(["Запуск остановлен"]);
  page.close();
});

it("migrates only unversioned drafts with the old Python starter", () => {
  const code = "def main():\n    \n\n\nmain()\n";
  const key = buildDraftKey(TEST_CONTEST_REF, first.id, TEST_USER.id);
  localStorage.setItem(key, JSON.stringify({ code }));
  expect(loadProblemDraft(key)?.code).toBe(starterTemplate(PYTHON3));
  saveProblemDraft(key, { code });
  expect(loadProblemDraft(key)?.code).toBe(code);
});
