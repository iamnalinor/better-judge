import type { JSX } from "react";

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

import {
  type ContestSession,
  type ProblemDetails,
  problemId,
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

const mountWorkspace = async (entry: string, session?: ContestSession) => {
  const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
  app.setSession(session ?? (await contestWithThreeSubmissions()));
  const view = render(
    <ContestAppProvider app={app} router={adapter}>
      <MemoryRouter initialEntries={[entry]}>
        <LocationLine />
        <ProblemWorkspace contestId={TEST_CONTEST_REF.contestId} problemId="1" />
      </MemoryRouter>
    </ContestAppProvider>,
  );
  return { ...view, app };
};

const showsPage = (page: string): void => {
  expect(screen.getByTestId("location")).toHaveTextContent(page);
};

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
    const { app } = await mountWorkspace("/ejudge/2401/1?tab=runs&run=2");

    expect(await screen.findByRole("link", { name: "Страница посылки" })).toHaveAttribute(
      "href",
      "/ejudge/2401/runs/2",
    );
    const previous = screen.getByRole("button", { name: /←\s*Предыдущая/u });
    const next = screen.getByRole("button", { name: /Следующая\s*→/u });
    expect(previous).toBeEnabled();
    expect(next).toBeEnabled();

    await user.keyboard("{ArrowRight}");
    expect(openRunHref()).toBe("/ejudge/2401/runs/3");
    showsPage("/ejudge/2401/1?tab=runs&run=3");

    // The newest submission has no next one: the key does nothing instead of wrapping around.
    expect(screen.getByRole("button", { name: /Следующая\s*→/u })).toBeDisabled();
    await user.keyboard("{ArrowRight}");
    showsPage("/ejudge/2401/1?tab=runs&run=3");

    await user.keyboard("{ArrowLeft}");
    showsPage("/ejudge/2401/1?tab=runs&run=2");
    await user.keyboard("{ArrowLeft}");
    showsPage("/ejudge/2401/1?tab=runs&run=1");
    expect(openRunHref()).toBe("/ejudge/2401/runs/1");

    expect(screen.getByRole("button", { name: /←\s*Предыдущая/u })).toBeDisabled();
    await user.keyboard("{ArrowLeft}");
    showsPage("/ejudge/2401/1?tab=runs&run=1");
    app.dispose();
  });

  it("leaves the arrows to the editor and to the submissions list", async () => {
    const user = userEvent.setup();
    const { app } = await mountWorkspace("/ejudge/2401/1?tab=runs&run=1");

    const editor = await screen.findByRole("textbox", { name: "Редактор кода" });
    await user.click(editor);
    await user.keyboard("{ArrowRight}{ArrowLeft}");
    showsPage("/ejudge/2401/1?tab=runs&run=1");

    // Back on the list there is no open submission to move from.
    await user.click(screen.getByRole("button", { name: "Посылки" }));
    showsPage("/ejudge/2401/1?tab=runs");
    expect(screen.getAllByRole("button", { name: /^[123]OK/u })).toHaveLength(3);
    await user.keyboard("{ArrowRight}{ArrowLeft}");
    showsPage("/ejudge/2401/1?tab=runs");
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
    const { app } = await mountWorkspace("/ejudge/2401/1?tab=runs&run=2");
    await screen.findByRole("link", { name: "Страница посылки" });

    screen.getByRole("tab", { name: /^Посылки/u }).focus();
    await user.keyboard("{ArrowLeft}");

    // The tab switched to the statement; the open submission did not change.
    showsPage("/ejudge/2401/1");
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
    const { app } = await mountWorkspace("/ejudge/2401/1", session);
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
  const { app } = await mountWorkspace("/ejudge/2401/1", {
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
    catalogStatus: base.status,
    status: () => Promise.resolve({ ...status, problems }),
    problem: loadProblem,
    runs: ({ problemId: id }) => (id === undefined ? pendingRuns.promise : Promise.resolve([])),
  });
  localStorage.setItem(key, selected.id);
  const { unmount } = render(
    <ContestAppProvider app={app} router={adapter}>
      <MemoryRouter initialEntries={["/ejudge/2401"]}>
        <LocationLine />
        <ProblemWorkspace contestId={TEST_CONTEST_REF.contestId} />
      </MemoryRouter>
    </ContestAppProvider>,
  );

  try {
    await waitFor(() => {
      expect(loadProblem.mock.calls[0]?.[0]).toBe(selected.id);
      showsPage("/ejudge/2401/22");
    });
  } finally {
    pendingRuns.resolve([]);
    unmount();
    localStorage.removeItem(key);
    app.dispose();
  }
});

it("prioritizes the active task and reads the remaining sidebar scores one at a time", async () => {
  const base = await contestWithThreeSubmissions();
  const status = await base.status();
  const problems = Array.from({ length: 22 }, (_, index) => ({
    ...problem,
    id: problemId(String(index + 1)),
    shortName: String(index + 1),
    title: `Task ${String(index + 1)}`,
  }));
  const first = Promise.withResolvers<ProblemDetails>();
  const second = Promise.withResolvers<ProblemDetails>();
  const read = vi.fn<ContestSession["problem"]>((id) =>
    id === problem.id ? first.promise : second.promise,
  );
  const { app, container } = await mountWorkspace("/ejudge/2401/1", {
    ...base,
    catalogStatus: base.status,
    status: () => Promise.resolve({ ...status, problems, scoreSystem: "kirov" as const }),
    problem: read,
  });
  await waitFor(() => {
    expect(read).toHaveBeenCalledOnce();
  });
  expect(read.mock.calls[0]?.[0]).toBe("1");
  expect(container.querySelector(":scope button [aria-busy=true]")).not.toBeNull();
  first.resolve({ ...problem, bestScore: 34, fullScore: 75 });
  await waitFor(() => {
    expect(read).toHaveBeenCalledTimes(2);
  });
  expect(read.mock.calls[1]?.[0]).toBe("2");
  expect(await screen.findAllByText("34/75")).not.toHaveLength(0);
  app.dispose();
});
