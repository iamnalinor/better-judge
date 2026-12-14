import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  type ContestSession,
  problemId,
  providerError,
  type Standings,
} from "@better-judge/contract";
import { ContestAppProvider, contestQueryKeys, createContestApp } from "@better-judge/ui";
import { StandingsView } from "@better-judge/ui/screens";

import {
  createMockProvider,
  createMockRouter,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
  TEST_USER,
} from "./support/mock-provider.ts";

const table: Standings = {
  frozen: true,
  virtual: false,
  problems: [{ id: problemId("1"), shortName: "A" }],
  rows: [
    {
      displayName: "Иван Иванов",
      place: "1",
      isCurrentUser: true,
      solved: 1,
      cells: [{ problemId: problemId("1"), verdict: { kind: "OK" } }],
    },
  ],
};

const mountStandings = (session: ContestSession, isNavigation = false) => {
  const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
  app.setSession(session);
  const view = render(
    <ContestAppProvider app={app} router={createMockRouter("/ejudge")}>
      <StandingsView
        contestId={TEST_CONTEST_REF.contestId}
        {...(isNavigation && { previousScreen: <p>Предыдущий экран</p> })}
      />
    </ContestAppProvider>,
  );
  return { ...view, app };
};

describe("standings availability", () => {
  it("renders the table and its title while the contest provides standings", async () => {
    const load = vi.fn<NonNullable<ContestSession["standings"]>["load"]>(() =>
      Promise.resolve(table),
    );
    const { app } = mountStandings({ ...createMockSession(), standings: { load } });

    expect(loading()).toBeVisible();
    expect(await screen.findByRole("heading", { name: "Результаты" })).toBeVisible();
    expect(screen.getByRole("main")).toHaveStyle({ maxWidth: "1088px" });
    expect(screen.getByText("Таблица заморожена")).toBeVisible();
    expect(screen.getByText("Иван Иванов")).toBeVisible();
    expect(load).toHaveBeenCalledOnce();
    expect(document.title).toBe("Результаты · Better Judge");
    app.dispose();
  });

  it("styles points by the problem maximum and falls back to the verdict when it is missing", async () => {
    const marks = [
      { maximum: 100, score: 100, verdict: { kind: "WA" }, tone: "OK" },
      { maximum: 100, score: 120, verdict: undefined, tone: "OK" },
      { maximum: 100, score: 30, verdict: { kind: "OK" }, tone: "partial" },
      { maximum: 100, score: 0, verdict: { kind: "OK" }, tone: "zero" },
      { maximum: undefined, score: 9, verdict: { kind: "OK" }, tone: "OK" },
      // Without the maximum a positive score that the judge did not accept is partial, as it is with one.
      { maximum: 0, score: 7, verdict: { kind: "PT" }, tone: "partial" },
      { maximum: undefined, score: 5, verdict: { kind: "WA" }, tone: "partial" },
      { maximum: undefined, score: 4, verdict: undefined, tone: "partial" },
      { maximum: undefined, score: 0, verdict: { kind: "PT" }, tone: "zero" },
    ] as const;
    const problems = marks.map(({ maximum }, index) => ({
      id: problemId(String(index + 1)),
      shortName: `A${index + 1}`,
      ...(maximum !== undefined && { fullScore: maximum }),
    }));
    const cells = marks.map(({ score, verdict }, index) => ({
      problemId: problemId(String(index + 1)),
      score,
      ...(verdict !== undefined && { verdict }),
    }));
    const standings: Standings = {
      ...table,
      problems,
      rows: [{ displayName: "Участник", place: "1", isCurrentUser: false, score: 266, cells }],
    };
    const { app, container } = mountStandings({
      ...createMockSession(),
      standings: { load: () => Promise.resolve(standings) },
    });
    expect(await screen.findByText("266")).toBeVisible();
    expect(
      [...container.querySelectorAll<HTMLElement>(".bj-vchip")].map((chip) => [
        chip.textContent,
        chip.dataset["v"],
      ]),
    ).toEqual(marks.map(({ score, tone }) => [String(score), tone]));
    expect(screen.getByText("30")).toHaveAttribute("title", "Полное решение · 30");
    app.dispose();
  });

  it("does not reuse standings cached by an older session of the same participant", async () => {
    const session = createMockSession();
    const { app } = mountStandings({
      ...session,
      standings: { load: () => Promise.resolve(table) },
    });
    expect(await screen.findByText("Иван Иванов")).toBeVisible();
    const response = Promise.withResolvers<Standings>();
    act(() => {
      app.setSession({ ...session, standings: { load: () => response.promise } });
    });
    expect(screen.queryByText("Иван Иванов")).toBeNull();
    response.resolve({ ...table, rows: [] });
    expect(await screen.findByText("Результатов пока нет")).toBeVisible();
    app.dispose();
  });

  it("expands the desktop page for a wide contest table", async () => {
    const problems = Array.from({ length: 22 }, (_, index) => ({
      id: problemId(String(index + 1)),
      shortName: String(index + 1),
    }));
    const standings: Standings = {
      ...table,
      problems,
      rows: [{ displayName: "Участник", place: "100–120", isCurrentUser: false, cells: [] }],
    };
    const { app } = mountStandings({
      ...createMockSession(),
      standings: { load: () => Promise.resolve(standings) },
    });

    expect(await screen.findByRole("heading", { name: "Результаты" })).toBeVisible();
    expect(screen.getByRole("main")).toHaveStyle({ maxWidth: "1184px" });
    app.dispose();
  });

  it("replaces the table with a page without retry when standings are withdrawn from the contest", async () => {
    const load = vi.fn<NonNullable<ContestSession["standings"]>["load"]>(() =>
      Promise.resolve(table),
    );
    const { app } = mountStandings({ ...createMockSession(), standings: { load } });
    expect(await screen.findByText("Иван Иванов")).toBeVisible();

    // The session is replaced by one without the standings feature.
    act(() => {
      app.setSession(createMockSession());
    });

    expect(await screen.findByRole("heading", { name: "Результаты недоступны" })).toBeVisible();
    expect(screen.getByText("В этом контесте таблица результатов недоступна.")).toBeVisible();
    expect(screen.getByRole("link", { name: "К посылкам" })).toHaveAttribute(
      "href",
      "/ejudge/contests/2401/runs",
    );
    expect(screen.queryByText("Иван Иванов")).toBeNull();
    expect(screen.queryByRole("button", { name: "Повторить" })).toBeNull();
    expect(document.title).toBe("Страница не найдена · Better Judge");
    app.dispose();
  });

  it("shows the page at once for a contest without standings and never asks for the table", async () => {
    const { app } = mountStandings(createMockSession());

    expect(await screen.findByRole("heading", { name: "Результаты недоступны" })).toBeVisible();
    expect(screen.getByRole("link", { name: "К посылкам" })).toHaveAttribute(
      "href",
      "/ejudge/contests/2401/runs",
    );
    // No standings request or cache entry for this contest.
    expect(
      app.queryClient.getQueryState(contestQueryKeys.standings(TEST_CONTEST_REF, TEST_USER.id)),
    ).toBeUndefined();
    expect(document.title).toBe("Страница не найдена · Better Judge");
    app.dispose();
  });
});

const loading = () => screen.queryByRole("status", { name: "Загрузка результатов" });

const advance = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

describe("standings navigation", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts loading immediately and skips the skeleton for a fast response", async () => {
    vi.useFakeTimers();
    const response = Promise.withResolvers<Standings>();
    const load = vi.fn(() => response.promise);
    const { app } = mountStandings({ ...createMockSession(), standings: { load } }, true);

    expect(load).toHaveBeenCalledOnce();
    expect(screen.getByText("Предыдущий экран")).toBeVisible();
    expect(loading()).toBeNull();

    await advance(100);
    response.resolve(table);
    await advance(1);

    expect(screen.getByText("Иван Иванов")).toBeVisible();
    expect(screen.queryByText("Предыдущий экран")).toBeNull();
    expect(loading()).toBeNull();
    app.dispose();
  });

  it("shares the grace period across availability and table loading and holds the visible skeleton", async () => {
    vi.useFakeTimers();
    const availability = Promise.withResolvers<boolean>();
    const response = Promise.withResolvers<Standings>();
    const load = vi.fn(() => response.promise);
    const { app } = mountStandings(
      {
        ...createMockSession(),
        standings: { isAvailable: () => availability.promise, load },
      },
      true,
    );

    await advance(150);
    availability.resolve(true);
    await advance(5);
    await advance(5);
    expect(load).toHaveBeenCalledOnce();
    expect(loading()).toBeNull();

    await advance(40);
    const skeleton = loading();
    expect(skeleton).toBeVisible();
    response.resolve(table);

    await advance(499);
    expect(loading()).toBe(skeleton);
    expect(screen.queryByText("Иван Иванов")).toBeNull();

    await advance(17);
    expect(screen.getByText("Иван Иванов")).toBeVisible();
    expect(loading()).toBeNull();
    app.dispose();
  });

  it("shows a cached table immediately and keeps it visible during a revalidation", () => {
    const response = Promise.withResolvers<Standings>();
    const session = { ...createMockSession(), standings: { load: () => response.promise } };
    const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
    app.setSession(session);
    app.queryClient.setQueryData(
      contestQueryKeys.standings(session.ref, session.user.id, app.getSessionVersion(session.ref)),
      table,
    );
    render(
      <ContestAppProvider app={app} router={createMockRouter("/ejudge")}>
        <StandingsView contestId={session.ref.contestId} previousScreen={<p>Предыдущий экран</p>} />
      </ContestAppProvider>,
    );

    expect(screen.getByText("Иван Иванов")).toBeVisible();
    expect(screen.queryByText("Предыдущий экран")).toBeNull();
    expect(loading()).toBeNull();
    app.dispose();
  });

  it("shows safe copyable diagnostics as soon as the failure arrives", async () => {
    vi.useFakeTimers();
    const response = Promise.withResolvers<Standings>();
    const { app } = mountStandings(
      {
        ...createMockSession(),
        standings: { load: () => response.promise },
      },
      true,
    );
    await advance(200);
    expect(loading()).toBeVisible();
    response.reject(
      providerError({ kind: "protocol", retryable: false }, "standings failed", {
        reason: "standings · HTTP 502",
      }),
    );
    await advance(1);

    expect(loading()).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent("standings · HTTP 502");
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal(
      "navigator",
      Object.assign(Object.create(navigator) as Navigator, {
        clipboard: { writeText },
      }),
    );
    try {
      fireEvent.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
      await advance(0);
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining("standings · HTTP 502"));
    } finally {
      vi.unstubAllGlobals();
      app.dispose();
    }
  });

  it.each(["account", "contest"])(
    "discards in-flight results after switching %s",
    async (scope) => {
      vi.useFakeTimers();
      const response = Promise.withResolvers<Standings>();
      const load = vi.fn((_signal?: AbortSignal) => response.promise);
      const { app, rerender } = mountStandings(
        { ...createMockSession(), standings: { load } },
        true,
      );
      const next = createMockSession({
        ref: { ...TEST_CONTEST_REF, contestId: scope === "contest" ? "2402" : "2401" },
        user:
          scope === "account" ? { id: "other", login: "other", displayName: "Другой" } : TEST_USER,
        withStandings: true,
      });

      act(() => {
        app.setSession(next);
      });
      rerender(
        <ContestAppProvider app={app} router={createMockRouter("/ejudge")}>
          <StandingsView contestId={next.ref.contestId} />
        </ContestAppProvider>,
      );
      expect(load.mock.calls[0]?.[0]?.aborted).toBe(true);
      response.resolve(table);
      await advance(800);
      expect(screen.getByText("Результатов пока нет")).toBeVisible();
      expect(screen.queryByText("Иван Иванов")).toBeNull();
      app.dispose();
    },
  );

  it("aborts the outstanding table query and clears the pending screen when leaving", async () => {
    vi.useFakeTimers();
    const response = Promise.withResolvers<Standings>();
    const load = vi.fn((_signal?: AbortSignal) => response.promise);
    const { app, unmount } = mountStandings({ ...createMockSession(), standings: { load } }, true);
    const signal = load.mock.calls[0]?.[0];
    expect(signal?.aborted).toBe(false);

    unmount();
    expect(signal?.aborted).toBe(true);
    response.resolve(table);
    await advance(800);

    expect(loading()).toBeNull();
    expect(screen.queryByText("Иван Иванов")).toBeNull();
    app.dispose();
  });
});
