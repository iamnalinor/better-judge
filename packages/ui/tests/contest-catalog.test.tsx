import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";

import type { ContestSummary } from "@better-judge/contract";

import { ContestAppProvider, createContestApp } from "@better-judge/ui";
import { ContestsView } from "@better-judge/ui/screens";

import { formatShortDate } from "../src/screens/parts/format.ts";
import {
  createMockProvider,
  createMockRouter,
  createMockSession,
  TEST_INSTANCE,
} from "./support/mock-provider.ts";

it("groups future, active and closed contests, keeping links with and without a session", async () => {
  const ref = (contestId: string) => ({ instance: TEST_INSTANCE, contestId });
  const startsAt = Date.now() + 86_400_000;
  const earlier = startsAt - 120_000;
  const contests: readonly ContestSummary[] = [
    { ref: ref("1"), title: "Без даты" },
    { ref: ref("2"), title: "Начнётся позже", startsAt },
    { ref: ref("3"), title: "Закрытый", endsAt: Date.now() - 10_000 },
    { ref: ref("4"), title: "Скорее начнётся", startsAt: earlier },
  ];
  const provider = createMockProvider({
    catalog: () => Promise.resolve({ load: () => Promise.resolve(contests) }),
  });
  const app = createContestApp({ provider, instance: TEST_INSTANCE });
  app.setSession(createMockSession({ ref: ref("4") }));
  render(
    <ContestAppProvider app={app} router={createMockRouter("/ejudge")}>
      <ContestsView />
    </ContestAppProvider>,
  );
  const upcoming = within(await screen.findByRole("region", { name: "Предстоящие" }));
  const links = upcoming.getAllByRole("link");
  expect(links.map((link) => link.textContent)).toEqual(["Скорее начнётся", "Начнётся позже"]);
  expect(upcoming.getByText(formatShortDate(startsAt))).toBeInTheDocument();
  expect(links[0]).toHaveAttribute("href", "/ejudge/4");
  expect(links[1]).toHaveAttribute("href", "/ejudge/login?contestId=2&next=%2Fejudge%2F2");
  expect(within(screen.getByRole("region", { name: "Идут" })).getByRole("link")).toHaveTextContent(
    "Без даты",
  );
  expect(
    within(screen.getByRole("region", { name: "Закрыты" })).getByRole("link"),
  ).toHaveTextContent("Закрытый");
  app.dispose();
});
