import type { JSX } from "react";

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

import {
  type ContestSession,
  type ProblemDetails,
  problemId,
  providerError,
  type RunDetails,
  runId,
  type RunSummary,
} from "@better-judge/contract";
import { ContestAppProvider, createContestApp, Modal } from "@better-judge/ui";
import { reactRouterAdapter } from "@better-judge/ui/react-router";
import { ProblemWorkspace } from "@better-judge/ui/screens";

import { useRunArrowShortcuts } from "../src/screens/parts/run-arrow-shortcuts.ts";
import {
  createMockProvider,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
} from "./support/mock-provider.ts";

const adapter = reactRouterAdapter("/ejudge");

const LocationLine = (): JSX.Element => {
  const location = adapter.useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
};

const problem: ProblemDetails = {
  id: problemId("1"),
  shortName: "A",
  title: "A+B",
  viewable: true,
  submittable: true,
  limits: {},
  languages: [],
};

const submission = (id: string): RunSummary => ({
  id: runId(id),
  problemId: problem.id,
  submittedAt: Number(id) * 1000,
  verdict: { kind: "OK" },
});

const contestWithThreeSubmissions = async (): Promise<ContestSession> => {
  const base = createMockSession();
  const baseStatus = await base.status();
  const runs = ["1", "2", "3"].map((id) => submission(id));
  return {
    ...base,
    problem: () => Promise.resolve(problem),
    runs: vi.fn<ContestSession["runs"]>(() => Promise.resolve(runs)),
    run: vi.fn<ContestSession["run"]>((id) =>
      Promise.resolve<RunDetails>({ ...submission(id), protocolDepth: "verdict" }),
    ),
    status: () =>
      Promise.resolve({
        ...baseStatus,
        problems: [
          { id: problem.id, shortName: "A", title: "A+B", viewable: true, submittable: true },
        ],
      }),
  };
};

const mountWorkspace = async (
  entry: string,
  session?: ContestSession,
  explicitProblemId: null | string = "1",
) => {
  const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
  app.setSession(session ?? (await contestWithThreeSubmissions()));
  const view = render(
    <ContestAppProvider app={app} router={adapter}>
      <MemoryRouter initialEntries={[entry]}>
        <LocationLine />
        <ProblemWorkspace
          contestId={TEST_CONTEST_REF.contestId}
          {...(explicitProblemId !== null && { problemId: explicitProblemId })}
        />
      </MemoryRouter>
    </ContestAppProvider>,
  );
  return { ...view, app };
};

const showsPage = (page: string): void => {
  expect(screen.getByTestId("location")).toHaveTextContent(page);
};

it.each([
  { problems: [problem], expectedPath: "/ejudge/contests/2401/problem/1" },
  { problems: [], expectedPath: "/ejudge/contests/2401" },
])("returns from a missing task to $expectedPath", async ({ problems, expectedPath }) => {
  const user = userEvent.setup();
  const base = await contestWithThreeSubmissions();
  const status = await base.status();
  const { app } = await mountWorkspace(
    "/ejudge/contests/2401/problem/404?tab=runs&run=2",
    { ...base, status: () => Promise.resolve({ ...status, problems }) },
    null,
  );
  try {
    expect(await screen.findByRole("heading", { name: "Задача не найдена" })).toBeVisible();
    const back = screen.getByRole("link", { name: "К задачам контеста" });
    expect(back).toHaveAttribute("href", "/ejudge/contests/2401");
    await user.click(back);
    await waitFor(() => {
      expect(screen.getByTestId("location").textContent).toBe(expectedPath);
      expect(screen.queryByRole("heading", { name: "Задача не найдена" })).toBeNull();
    });
  } finally {
    app.dispose();
  }
});

const openRunHref = (): null | string =>
  screen.getByRole("link", { name: "Страница посылки" }).getAttribute("href");

type ShortcutProbeProps = {
  readonly onNext: () => void;
  readonly onPrev: () => void;
};

const ShortcutProbe = ({ onNext, onPrev }: ShortcutProbeProps): JSX.Element => {
  useRunArrowShortcuts({ isActive: true, onNext, onPrev });
  return (
    <Modal onClose={vi.fn()} open size="sm" title="Настройки компилятора">
      <button type="button">Внутри диалога</button>
    </Modal>
  );
};

describe("submission navigation in the workspace", () => {
  it("moves between submissions with the arrow keys the footer shows", async () => {
    const user = userEvent.setup();
    const { app } = await mountWorkspace("/ejudge/contests/2401/problem/1?tab=runs&run=2");

    expect(await screen.findByRole("link", { name: "Страница посылки" })).toHaveAttribute(
      "href",
      "/ejudge/contests/2401/runs/2",
    );
    const previous = screen.getByRole("button", { name: /←\s*Предыдущая/u });
    const next = screen.getByRole("button", { name: /Следующая\s*→/u });
    expect(previous).toBeEnabled();
    expect(next).toBeEnabled();

    await user.keyboard("{ArrowRight}");
    expect(openRunHref()).toBe("/ejudge/contests/2401/runs/3");
    showsPage("/ejudge/contests/2401/problem/1?tab=runs&run=3");

    // The newest submission has no next one: the key does nothing instead of wrapping around.
    expect(screen.getByRole("button", { name: /Следующая\s*→/u })).toBeDisabled();
    await user.keyboard("{ArrowRight}");
    showsPage("/ejudge/contests/2401/problem/1?tab=runs&run=3");

    await user.keyboard("{ArrowLeft}");
    showsPage("/ejudge/contests/2401/problem/1?tab=runs&run=2");
    await user.keyboard("{ArrowLeft}");
    showsPage("/ejudge/contests/2401/problem/1?tab=runs&run=1");
    expect(openRunHref()).toBe("/ejudge/contests/2401/runs/1");

    expect(screen.getByRole("button", { name: /←\s*Предыдущая/u })).toBeDisabled();
    await user.keyboard("{ArrowLeft}");
    showsPage("/ejudge/contests/2401/problem/1?tab=runs&run=1");
    app.dispose();
  });

  it("leaves the arrows to the editor and to the submissions list", async () => {
    const user = userEvent.setup();
    const { app } = await mountWorkspace("/ejudge/contests/2401/problem/1?tab=runs&run=1");

    const editor = await screen.findByRole("textbox", { name: "Редактор кода" });
    await user.click(editor);
    await user.keyboard("{ArrowRight}{ArrowLeft}");
    showsPage("/ejudge/contests/2401/problem/1?tab=runs&run=1");

    // Back on the list there is no open submission to move from.
    await user.click(screen.getByRole("button", { name: "Посылки" }));
    showsPage("/ejudge/contests/2401/problem/1?tab=runs");
    expect(screen.getAllByRole("button", { name: /^[123]Полное решение/u })).toHaveLength(3);
    await user.keyboard("{ArrowRight}{ArrowLeft}");
    showsPage("/ejudge/contests/2401/problem/1?tab=runs");
    app.dispose();
  });

  it("lets an open dialog keep the arrow keys", async () => {
    const user = userEvent.setup();
    const onPrev = vi.fn();
    const onNext = vi.fn();
    render(<ShortcutProbe onNext={onNext} onPrev={onPrev} />);

    await user.click(screen.getByRole("button", { name: "Внутри диалога" }));
    await user.keyboard("{ArrowRight}{ArrowLeft}");

    expect(onNext).not.toHaveBeenCalled();
    expect(onPrev).not.toHaveBeenCalled();
  });

  it("leaves the arrow keys to a control that handles them itself", async () => {
    const user = userEvent.setup();
    const onPrev = vi.fn();
    const onNext = vi.fn();
    const handled: string[] = [];
    const HandledProbe = (): JSX.Element => {
      useRunArrowShortcuts({ isActive: true, onNext, onPrev });
      return (
        <button
          onKeyDown={(event) => {
            event.preventDefault();
            handled.push(event.key);
          }}
          type="button"
        >
          Свой обработчик стрелок
        </button>
      );
    };
    render(<HandledProbe />);

    await user.click(screen.getByRole("button", { name: "Свой обработчик стрелок" }));
    await user.keyboard("{ArrowRight}{ArrowLeft}");

    expect(handled).toEqual(["ArrowRight", "ArrowLeft"]);
    expect(onNext).not.toHaveBeenCalled();
    expect(onPrev).not.toHaveBeenCalled();
  });

  it("moves between the statement tabs rather than submissions when a tab has focus", async () => {
    const user = userEvent.setup();
    const { app } = await mountWorkspace("/ejudge/contests/2401/problem/1?tab=runs&run=2");
    await screen.findByRole("link", { name: "Страница посылки" });

    screen.getByRole("tab", { name: /^Посылки/u }).focus();
    await user.keyboard("{ArrowLeft}");

    // The tab switched to the statement; the open submission did not change.
    showsPage("/ejudge/contests/2401/problem/1");
    expect(screen.queryByRole("link", { name: "Страница посылки" })).toBeNull();
    app.dispose();
  });
});

it.each([true, false])(
  "limits problem navigation while preserving an explicit link (wide: %s)",
  async (wide) => {
    const original = globalThis.matchMedia;
    const media = vi
      .spyOn(globalThis, "matchMedia")
      .mockImplementation((query) =>
        Object.defineProperty(original(query), "matches", { value: wide }),
      );
    const base = await contestWithThreeSubmissions();
    const status = await base.status();
    const mine = { id: problemId("2"), shortName: "B", title: "Задача варианта" };
    const session: ContestSession = {
      ...base,
      status: () => Promise.resolve({ ...status, problems: [...status.problems, mine] }),
      variant: { load: () => Promise.resolve([mine.id]) },
    };
    const { app } = await mountWorkspace("/ejudge/contests/2401/problem/1", session);
    try {
      expect(await screen.findByRole("button", { name: /^B[.\s]*Задача варианта/u })).toBeVisible();
      expect(screen.queryByRole("button", { name: /^A[.\s]*A\+B/u })).toBeNull();
      expect(await screen.findByRole("heading", { name: /A\+B/u })).toBeVisible();
    } finally {
      media.mockRestore();
      app.dispose();
    }
  },
);

it("reserves the mobile task strip's height while the variant loads", async () => {
  const original = globalThis.matchMedia;
  const media = vi
    .spyOn(globalThis, "matchMedia")
    .mockImplementation((query) =>
      Object.defineProperty(original(query), "matches", { value: false }),
    );
  const variant = Promise.withResolvers<readonly (typeof problem.id)[]>();
  const base = await contestWithThreeSubmissions();
  const { app } = await mountWorkspace("/ejudge/contests/2401/problem/1", {
    ...base,
    variant: { load: () => variant.promise },
  });
  try {
    const strip = screen.getByRole("navigation", { name: "Задачи" });
    expect(strip).toBeEmptyDOMElement();
    expect(strip).toHaveClass("min-h-[58px]");
    variant.resolve([problem.id]);
    await screen.findByRole("button", { name: /^A\. A\+B/u });
    expect(strip).toHaveClass("min-h-[58px]");
  } finally {
    variant.resolve([]);
    media.mockRestore();
    app.dispose();
  }
});

it("opens the previously selected task while contest-wide submissions are still loading", async () => {
  const base = await contestWithThreeSubmissions();
  const status = await base.status();
  const stored = JSON.stringify([
    TEST_INSTANCE.origin,
    TEST_INSTANCE.entryPath,
    TEST_CONTEST_REF.contestId,
    base.user.id,
  ]);
  const key = `bj:last-problem:${stored}`;
  const selected = { ...problem, id: problemId("22"), title: "Previously selected task" };
  const problems = [
    ...Array.from({ length: 21 }, (_, index) => ({ ...problem, id: problemId(String(index + 1)) })),
    selected,
  ];
  const pendingRuns = Promise.withResolvers<readonly RunSummary[]>();
  const loadProblem = vi.fn<ContestSession["problem"]>(() => Promise.resolve(selected));
  const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
  app.setSession({
    ...base,
    hasDeferredDiscovery: true as const,
    status: () => Promise.resolve({ ...status, problems }),
    problem: loadProblem,
    runs: ({ problemId: id }) => (id === undefined ? pendingRuns.promise : Promise.resolve([])),
  });
  localStorage.setItem(key, selected.id);
  const { unmount } = render(
    <ContestAppProvider app={app} router={adapter}>
      <MemoryRouter initialEntries={["/ejudge/contests/2401"]}>
        <LocationLine />
        <ProblemWorkspace contestId={TEST_CONTEST_REF.contestId} />
      </MemoryRouter>
    </ContestAppProvider>,
  );

  try {
    await waitFor(() => {
      expect(loadProblem.mock.calls[0]?.[0]).toBe(selected.id);
      showsPage("/ejudge/contests/2401/problem/22");
    });
  } finally {
    pendingRuns.resolve([]);
    unmount();
    localStorage.removeItem(key);
    app.dispose();
  }
});

it("keeps the active task in its variant slot and reveals every remaining row together", async () => {
  const original = globalThis.matchMedia;
  const media = vi
    .spyOn(globalThis, "matchMedia")
    .mockImplementation((query) =>
      Object.defineProperty(original(query), "matches", { value: true }),
    );
  const user = userEvent.setup();
  const base = await contestWithThreeSubmissions();
  const status = await base.status();
  const problems = [4, 5, 6, 7, 8, 10, 13, 15].map((number) => ({
    ...problem,
    id: problemId(String(number)),
    shortName: String(number),
    title: `Task ${String(number)}`,
    bestScore: number,
    fullScore: 75,
  }));
  const variant = problems.filter(({ id }) => id !== "6");
  const variantRuns = variant.map(({ id }, index) => ({
    id: runId(String(100 + index)),
    problemId: id,
    submittedAt: 1_700_000_000_000 + index * 1000,
    verdict: { kind: "WA" as const },
  }));
  const pending = new Map(variant.map(({ id }) => [id, Promise.withResolvers<ProblemDetails>()]));
  const read = vi.fn<ContestSession["problem"]>(
    (id) => pending.get(id)?.promise ?? Promise.reject(new Error("Unexpected problem")),
  );
  const { app, unmount } = await mountWorkspace(
    "/ejudge/contests/2401/problem/10",
    {
      ...base,
      hasDeferredDiscovery: true as const,
      runs: () => Promise.resolve(variantRuns),
      status: () => Promise.resolve({ ...status, problems, scoreSystem: "points" }),
      problem: read,
      statement: (id) => Promise.resolve({ format: "text", body: `Statement ${id}` }),
      variant: { load: () => Promise.resolve(variant.map(({ id }) => id)) },
    },
    null,
  );
  const list = within(screen.getByRole("complementary", { name: "Задачи" }));
  const placeholders = () => list.queryAllByRole("button", { busy: true });
  const task = (id: string) => {
    const index = variant.findIndex((entry) => entry.id === id);
    const button = list.getAllByRole("button")[index + 1];
    if (button === undefined) {
      throw new Error(`Missing row for task ${id}`);
    }
    return button;
  };
  const answer = (id: string) => {
    const details = problems.find((item) => item.id === id);
    if (details === undefined) {
      throw new Error("Missing problem fixture");
    }
    pending.get(problemId(id))?.resolve(details);
  };

  try {
    expect(await screen.findByText("Statement 10")).toBeVisible();
    expect(read.mock.calls.map(([id]) => id)).toEqual(["10"]);
    expect(placeholders()).toHaveLength(7);
    expect(placeholders()[4]).toHaveAttribute("aria-current", "true");
    answer("10");
    await waitFor(() => {
      expect(task("10")).toHaveTextContent("10/75");
      expect(task("4")).not.toHaveTextContent("Task 4");
      expect(placeholders()).toHaveLength(6);
      expect(read.mock.calls.map(([id]) => id)).toEqual(["10", "4"]);
    });

    await user.click(task("15"));
    expect(await screen.findByText("Statement 15")).toBeVisible();
    expect(read.mock.calls.map(([id]) => id)).toEqual(["10", "4", "15"]);
    answer("15");
    await waitFor(() => {
      expect(task("15")).toHaveTextContent("15/75");
      expect(placeholders()).toHaveLength(6);
    });
    await user.click(task("10"));
    await waitFor(() => {
      expect(task("10")).toHaveTextContent("10/75");
    });

    const failed = providerError({ kind: "forbidden", retryable: false }, "unsafe raw body", {
      httpStatus: 403,
    });
    pending.get(problemId("4"))?.reject(failed);
    await waitFor(() => {
      expect(read.mock.calls.some(([id]) => id === "5")).toBe(true);
    });
    const invalid = providerError({ kind: "protocol", retryable: false }, "private session token");
    pending.get(problemId("5"))?.reject(invalid);
    for (const id of ["7", "8", "13"]) {
      await waitFor(() => {
        expect(read.mock.calls.some(([called]) => called === id)).toBe(true);
      });
      expect(placeholders()).toHaveLength(6);
      answer(id);
    }
    await waitFor(() => {
      expect(placeholders()).toHaveLength(0);
    });
    expect(task("10")).toHaveAttribute("aria-current", "true");
    expect(task("13")).toHaveTextContent("13/75");
    expect(within(task("4")).getByRole("img", { name: "Результат недоступен" })).toBeVisible();
    const diagnostic = list.getByRole("alert");
    expect(
      within(diagnostic).getByText("Не удалось загрузить результаты по задачам 4, 5."),
    ).toBeVisible();
    expect(diagnostic).toHaveTextContent(/Задача 4: .*HTTP 403/u);
    expect(diagnostic).toHaveTextContent(/Задача 5: Неожиданный ответ сервера/u);
    expect(within(diagnostic).getByRole("button", { name: "Повторить" })).toBeEnabled();
    const copy = within(diagnostic).getByRole("button", { name: "Скопировать ошибку" });
    await user.click(copy);
    const copied = await navigator.clipboard.readText();
    expect(copied).toContain("HTTP 403");
    expect(copied).toContain("Неожиданный ответ сервера");
    expect(copied).not.toMatch(/raw body|session token/u);

    // The fallback selects the diagnostic, which holds the copied lines.
    const alert = vi.spyOn(globalThis, "alert").mockImplementation(() => undefined);
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValueOnce(
      "Clipboard locked by another app",
    );
    await user.click(copy);
    expect(alert).toHaveBeenCalledExactlyOnceWith(
      "Не удалось скопировать\n\nClipboard locked by another app",
    );
    expect(document.getSelection()?.toString()).toBe(copied);
    await user.click(task("13"));
    expect(await screen.findByText("Statement 13")).toBeVisible();
    expect(placeholders()).toHaveLength(0);
    expect(read.mock.calls.filter(([id]) => id === "13")).toHaveLength(1);
  } finally {
    for (const { resolve } of pending.values()) {
      resolve(problem);
    }
    unmount();
    media.mockRestore();
    app.dispose();
  }
});
