import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  type ContestSession,
  type Language,
  languageId,
  type ProblemDetails,
  problemId,
  runId,
} from "@better-judge/contract";

import { buildDraftKey, saveProblemDraft } from "../src/screens/workspace/drafts.ts";
import { createMockSession, TEST_CONTEST_REF, TEST_USER } from "./support/mock-provider.ts";
import { mountWorkspace, problem, trackStatementScroll } from "./support/submission-workspace.tsx";

const LANGUAGES: readonly Language[] = [
  {
    id: languageId("2"),
    shortName: "gcc",
    name: "GNU C",
    toolchain: { family: "c", kind: "gcc" },
  },
  {
    id: languageId("3"),
    shortName: "g++",
    name: "GNU C++",
    toolchain: { family: "cpp", kind: "gcc" },
  },
  {
    id: languageId("23"),
    shortName: "python3",
    name: "Python 3",
    toolchain: { family: "python", kind: "python" },
  },
];
const PYTHON = "print(sum(map(int, input().split())))\n";
const CPP = "#include <iostream>\nint main() {}\n";

const first: ProblemDetails = { ...problem, languages: LANGUAGES.map(({ id }) => id) };
const second: ProblemDetails = { ...first, id: problemId("2"), shortName: "B", title: "Sum" };
const problems = [first, second];

/** A workspace whose problems, and so their language lists, answer only when told to. */
const openSlowWorkspace = async () => {
  const gates = new Map(problems.map(({ id }) => [id, Promise.withResolvers<undefined>()]));
  const base = createMockSession();
  const status = await base.status();
  const submit = vi.fn<ContestSession["submit"]>().mockResolvedValue({ runId: runId("7") });
  const { app, unmount } = mountWorkspace({
    ...base,
    problem: async (id) => {
      await gates.get(id)?.promise;
      return id === second.id ? second : first;
    },
    status: () => Promise.resolve({ ...status, problems, languages: LANGUAGES }),
    submit,
  });
  const user = userEvent.setup();
  return {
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
    notes: () => app.toasts.getSnapshot().map(({ title }) => title),
    refreshStatus: async () => {
      await act(async () => {
        await app.queryClient.invalidateQueries();
      });
    },
    pickLanguage: async (name: RegExp) => {
      await user.click(screen.getByRole("button", { name: /^Язык:/u }));
      await user.click(screen.getByRole("option", { name }));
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

afterEach(() => {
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
    await page.upload("solution.rs", "fn main() {}\n");
    await page.deliverLanguages();
    expect(languageButton()).toHaveAccessibleName("Язык: GNU C");
    expect(page.notes()).toEqual([]);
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

  it("detects the language when the list arrives while the file is still being read", async () => {
    const page = await openSlowWorkspace();
    const file = new File([PYTHON], "solution.py");
    const reading = Promise.withResolvers<string>();
    vi.spyOn(file, "text").mockReturnValue(reading.promise);
    await page.user.upload(await screen.findByLabelText("Загрузить файл"), file);
    await page.deliverLanguages();
    expect(languageButton()).toHaveAccessibleName("Язык: GNU C");

    await act(async () => {
      reading.resolve(PYTHON);
      await reading.promise;
    });
    expect(languageButton()).toHaveAccessibleName("Язык: Python 3");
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
