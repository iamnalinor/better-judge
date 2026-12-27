// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, test, vi } from "vitest";

import type * as Ui from "@better-judge/ui";

import { HeaderBar } from "../src/app-header.tsx";

const { catalog, accountUser } = vi.hoisted(() => ({ catalog: vi.fn(), accountUser: vi.fn() }));

vi.mock("@better-judge/ui", async (importOriginal) => {
  const { Link } = await import("react-router");
  return {
    ...(await importOriginal<typeof Ui>()),
    useAccountUser: accountUser,
    useCatalogQuery: catalog,
    useContestApp: () => ({ account: {} }),
    useContestStatusQuery: () => ({}),
    useRouterAdapter: () => ({ Link, basePath: "/judge" }),
    ConnectionBanner: () => null,
    DeadlineBadge: () => null,
    AccountMenu: () => null,
  };
});

afterEach(cleanup);

test.each([
  { state: "pending", data: undefined, hasLink: false },
  { state: "unavailable", data: { available: false }, hasLink: false },
  { state: "empty", data: { available: true, contests: [] }, hasLink: false },
  { state: "loaded", data: { available: true, contests: [{}] }, hasLink: true },
  { state: "failed", data: undefined, hasLink: true },
  { state: "signed out", data: { available: true, contests: [{}] }, hasLink: false },
])("catalog link when $state", ({ state, data, hasLink }) => {
  accountUser.mockReturnValue(state === "signed out" ? undefined : { id: "1" });
  catalog.mockReturnValue({ data, isError: state === "failed" });
  render(
    <MemoryRouter>
      <HeaderBar contestId={undefined} />
    </MemoryRouter>,
  );
  expect(catalog).toHaveBeenCalledWith(state !== "signed out");
  expect(screen.queryByRole("link")?.getAttribute("href")).toBe(hasLink ? "/judge" : undefined);
});
