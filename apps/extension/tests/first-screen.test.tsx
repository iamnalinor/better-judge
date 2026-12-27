import type { ComponentType, ReactNode } from "react";

// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import type { parseContestPath } from "@better-judge/ui";

import { JudgeScreens } from "../src/app/judge-screens.tsx";

const { notifyPage, load } = vi.hoisted(() => ({
  notifyPage: vi.fn(),
  load: vi.fn<() => Promise<{ Component: ComponentType }>>(),
}));
vi.mock("../src/startup-error.ts", () => ({ reportStartupError: vi.fn() }));
vi.mock("../src/app/embedding.ts", () => ({ isEmbedded: true, notifyPage, followPage: vi.fn() }));
vi.mock("../src/app/create-judge-app.ts", () => ({
  createJudgeApp: () => ({
    app: { subscribeSessions: () => vi.fn() },
    course: {},
    dispose: vi.fn(),
  }),
}));
vi.mock(import("../src/app/course.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  useCourse: () => ({ title: undefined }),
}));
vi.mock("@better-judge/ui/react-router", () => ({
  reactRouterAdapter: () => ({}),
  createContestRoutes: ({ layout }: { layout: ComponentType }) => [
    {
      Component: layout,
      children: [
        { path: "contests/:contestId", lazy: load },
        { path: "contests/:contestId/*", Component: () => "not found" },
      ],
    },
  ],
}));
vi.mock("@better-judge/ui", async (importOriginal) => ({
  parseContestPath: (await importOriginal<{ parseContestPath: typeof parseContestPath }>())
    .parseContestPath,
  ContestAppProvider: ({ children }: { children: ReactNode }) => children,
  installClassicScrollbarFade: () => undefined,
}));
vi.mock("@better-judge/app-shell", () => ({
  AppFrame: ({ children }: { children: ReactNode }) => children,
  ContestGate: ({ children }: { children: ReactNode }) => children,
  HeaderBar: () => null,
  RouteError: () => "error",
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

test.each([true, false])(
  "first lazy route settles before the frame answers (success %s)",
  async (success) => {
    const pending = Promise.withResolvers<{ Component: ComponentType }>();
    load.mockReturnValue(pending.promise);
    history.replaceState(null, "", "/app.html#/contests/7");
    const address = {
      instance: { origin: "https://judge.example", entryPath: "/new-client" },
      contestId: "7",
    };
    render(<JudgeScreens address={address} />);
    await waitFor(() => {
      expect(load).toHaveBeenCalled();
    });
    expect(notifyPage).not.toHaveBeenCalled();
    if (success) {
      pending.resolve({ Component: () => <main>Contest</main> });
    } else {
      pending.reject(new Error("route failed"));
    }
    await screen.findByText(success ? "Contest" : "error");
    await waitFor(() => {
      expect(notifyPage).toHaveBeenCalledExactlyOnceWith(
        address,
        success ? "better-judge:ready" : "better-judge:failed",
      );
    });
  },
);

test("a regular 404 in the same contest discards the handover before a later login", async () => {
  history.replaceState(null, "", "/app.html#/contests/7/PROBLEM/1");
  const takeLogin = vi.fn<() => undefined>();
  const address = {
    instance: { origin: "https://judge.example", entryPath: "/new-client" },
    contestId: "7",
  };
  render(<JudgeScreens address={address} takeLogin={takeLogin} />);
  await screen.findByText("not found");
  expect(takeLogin).toHaveBeenCalled();
});
