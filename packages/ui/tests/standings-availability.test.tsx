import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { type ContestSession, problemId, type Standings } from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";
import { StandingsView } from "@better-judge/ui/screens";

import {
  createMockProvider,
  createMockRouter,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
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

const mountStandings = (session: ContestSession) => {
  const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
  app.setSession(session);
  const view = render(
    <ContestAppProvider app={app} router={createMockRouter("/ejudge")}>
      <StandingsView contestId={TEST_CONTEST_REF.contestId} />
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

    expect(await screen.findByRole("heading", { name: "Результаты" })).toBeVisible();
    expect(screen.getByRole("main")).toHaveStyle({ maxWidth: "1088px" });
    expect(screen.getByText("Таблица заморожена")).toBeVisible();
    expect(screen.getByText("Иван Иванов")).toBeVisible();
    expect(load).toHaveBeenCalledOnce();
    expect(document.title).toBe("Результаты · Better Judge");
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
      "/ejudge/2401/runs",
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
      "/ejudge/2401/runs",
    );
    // The session has no standings loader, so no query for the table is ever created.
    expect(
      app.queryClient
        .getQueryCache()
        .getAll()
        .filter((query) => JSON.stringify(query.queryKey).includes('"standings"')),
    ).toEqual([]);
    expect(document.title).toBe("Страница не найдена · Better Judge");
    app.dispose();
  });
});
