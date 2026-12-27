// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { HeaderBar } from "@better-judge/app-shell";

vi.mock("@better-judge/ui", async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  return {
    ...original,
    AccountMenu: () => null,
    BrandMark: () => null,
    BrandWordmark: () => null,
    ConnectionBanner: () => null,
    ContestNavTabs: () => null,
    ContestProgressBadge: () => null,
    DeadlineBadge: () => <span>Срок</span>,
    FadingText: ({ children }: { readonly children: string }) => <span>{children}</span>,
    useAccountUser: () => undefined,
    useCatalogQuery: () => ({ data: { available: false }, isError: false }),
    useContestApp: () => ({ instance: {} }),
    useRouterAdapter: () => ({
      basePath: "",
      Link: ({ to, title }: { readonly to: string; readonly title: string }) => (
        <a href={to}>{title}</a>
      ),
    }),
    useContestStatusQuery: () => ({
      data: { title: "Судья", problems: [{ id: "7", shortName: "7", title: "Вне варианта" }] },
    }),
  };
});
vi.mock("../../../packages/app-shell/src/theme-toggle.tsx", () => ({ ThemeToggle: () => null }));
afterEach(cleanup);

test("the header uses the variant-aware entry route and mounts the clock once", () => {
  render(<HeaderBar contestId="42" contestTitle="Домашняя работа" />);
  expect(screen.getByRole("link", { name: "Домашняя работа" }).getAttribute("href")).toBe(
    "/contests/42",
  );
  expect(screen.getAllByText("Срок")).toHaveLength(1);
});
