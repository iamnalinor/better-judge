// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, test, vi } from "vitest";

import type * as Ui from "@better-judge/ui";

import { ContestGate } from "../src/contest-gate.tsx";

vi.mock("@better-judge/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof Ui>()),
  useContestApp: () => ({ instance: { origin: "https://judge.invalid", entryPath: "/client" } }),
  useContestStatusQuery: () => ({ data: { phase: "notStarted" } }),
  useRouterAdapter: () => ({ basePath: "/judge" }),
  JuryNotices: () => <span>Watching announcements</span>,
}));

afterEach(cleanup);

test.each(["questions", "runs"])("keeps announcements available before the start on %s", (path) => {
  render(
    <MemoryRouter initialEntries={[`/judge/contests/7/${path}`]}>
      <ContestGate contestId="7">Messages</ContestGate>
    </MemoryRouter>,
  );
  expect(screen.queryByText("Messages") !== null).toBe(path === "questions");
  expect(screen.queryByText("Watching announcements") !== null).toBe(path === "runs");
});
