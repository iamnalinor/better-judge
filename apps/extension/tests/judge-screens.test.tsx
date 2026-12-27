// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { StrictMode } from "react";
import { expect, test, vi } from "vitest";

import { JudgeScreens } from "../src/app/judge-screens.tsx";

const { apps, clears, disposals, routers, runners } = vi.hoisted(() => {
  const disposed: (() => void)[] = [];
  const cleared: (() => void)[] = [];
  const createDisposable = () => {
    const dispose = vi.fn<() => void>();
    disposed.push(dispose);
    return { dispose };
  };
  return {
    apps: vi.fn(() => {
      const clear = vi.fn<() => void>();
      cleared.push(clear);
      return {
        ...createDisposable(),
        queryClient: { clear },
        subscribeSessions: () => () => undefined,
      };
    }),
    clears: cleared,
    disposals: disposed,
    routers: vi.fn(createDisposable),
    runners: vi.fn(createDisposable),
  };
});

vi.mock("@wxt-dev/browser", () => ({
  browser: { runtime: { getURL: () => "https://extension.example/bj/runner/" } },
}));
vi.mock("@better-judge/runner", () => ({ createRunner: runners }));
vi.mock("@better-judge/ui", () => ({
  createContestApp: apps,
  ContestAppProvider: () => null,
  installClassicScrollbarFade: () => undefined,
}));
vi.mock("@better-judge/ui/react-router", () => ({
  createContestRoutes: () => [],
  reactRouterAdapter: () => ({}),
}));
vi.mock("react-router", () => ({ createHashRouter: routers, RouterProvider: () => null }));

test("revoking and restoring access releases every mounted app, even in Strict Mode", () => {
  const address = { instance: { origin: "https://judge.example", entryPath: "/new-client" } };
  const screens = (
    <StrictMode>
      <JudgeScreens address={address} />
    </StrictMode>
  );
  const view = render(screens);
  view.rerender(null);
  const first = apps.mock.calls.length;
  expect(first).toBeGreaterThan(0);
  view.rerender(screens);
  expect(apps.mock.calls.length).toBeGreaterThan(first);
  view.unmount();
  const count = apps.mock.calls.length;
  expect(clears).toHaveLength(count);
  expect(routers).toHaveBeenCalledTimes(count);
  expect(runners).toHaveBeenCalledTimes(count);
  for (const release of [...clears, ...disposals]) {
    expect(release).toHaveBeenCalledOnce();
  }
});
