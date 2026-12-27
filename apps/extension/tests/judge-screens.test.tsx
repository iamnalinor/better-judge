// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { StrictMode } from "react";
import { expect, test, vi } from "vitest";

import { JudgeScreens } from "../src/app/judge-screens.tsx";

const { apps, runners, routers } = vi.hoisted(() => ({
  apps: vi.fn(() => ({ dispose: vi.fn(), queryClient: { clear: vi.fn() } })),
  runners: vi.fn(() => ({ dispose: vi.fn() })),
  routers: vi.fn(() => ({ dispose: vi.fn() })),
}));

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
  const first = apps.mock.results.length;
  expect(first).toBeGreaterThan(0);
  view.rerender(screens);
  expect(apps.mock.results.length).toBeGreaterThan(first);
  view.unmount();
  for (const { value: app } of apps.mock.results) {
    expect(app.dispose).toHaveBeenCalledOnce();
    expect(app.queryClient.clear).toHaveBeenCalledOnce();
  }
  expect(routers).toHaveBeenCalledTimes(apps.mock.results.length);
  expect(runners).toHaveBeenCalledTimes(apps.mock.results.length);
  for (const { value } of [...routers.mock.results, ...runners.mock.results]) {
    expect(value.dispose).toHaveBeenCalledOnce();
  }
});
