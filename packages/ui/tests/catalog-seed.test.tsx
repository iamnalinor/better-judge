import { render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import {
  type AccountAccess,
  type ContestSession,
  type DeadlineNote,
  problemId,
  runId,
  type RunSummary,
  type UserIdentity,
} from "@better-judge/contract";
import { ContestAppProvider, contestQueryKeys, createContestApp } from "@better-judge/ui";
import { ContestsView } from "@better-judge/ui/screens";

import { shareCatalogSeed } from "../src/screens/parts/catalog-seed.ts";
import { useDeadlinesQuery, useRunsQuery } from "../src/screens/parts/session-queries.ts";
import {
  createMockProvider,
  createMockRouter,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
  TEST_USER,
} from "./support/mock-provider.ts";

const ref = TEST_CONTEST_REF;
const mine = { id: problemId("1"), shortName: "A", title: "Своя" };
const hidden = { id: problemId("2"), shortName: "B", title: "Чужая" };
const runs: readonly RunSummary[] = [
  { id: runId("7"), problemId: mine.id, submittedAt: 1, verdict: { kind: "OK" } },
  { id: runId("9"), problemId: hidden.id, submittedAt: 2, verdict: { kind: "WA" } },
];
const deadline: DeadlineNote = { at: Date.now() + 86_400_000, title: "Срок контеста" };
const otherUser: UserIdentity = { id: "another-user", login: "other", displayName: "Другой" };

const setup = (
  options: { readonly failDeadlines?: boolean; readonly loadVariant?: () => Promise<never[]> } = {},
) => {
  const loadRuns = vi.fn<ContestSession["runs"]>().mockResolvedValue(runs);
  const loadDeadlines = vi.fn<() => Promise<readonly DeadlineNote[]>>();
  if (options.failDeadlines === true) {
    loadDeadlines.mockRejectedValue(new Error("unavailable"));
  } else {
    loadDeadlines.mockResolvedValue([deadline]);
  }
  const enter = (user: UserIdentity): ContestSession => ({
    ...createMockSession({
      ref,
      user,
      status: () =>
        Promise.resolve({ ref, title: "Контест", problems: [mine, hidden], languages: [] }),
    }),
    runs: loadRuns,
    variant: { load: options.loadVariant ?? (() => Promise.resolve([mine.id])) },
    deadlines: { load: loadDeadlines },
  });
  const login = vi.fn<AccountAccess["login"]>((_instance, input) => {
    const user = input.login === TEST_USER.login ? TEST_USER : otherUser;
    return Promise.resolve({
      user,
      catalog: { load: () => Promise.resolve([{ ref, title: "Контест" }]) },
      enter: () => Promise.resolve(enter(user)),
      logout: () => Promise.resolve(),
    });
  });
  const app = createContestApp({
    provider: { ...createMockProvider(), account: { login } },
    instance: TEST_INSTANCE,
  });
  return { app, loadDeadlines, loadRuns };
};

type App = ReturnType<typeof setup>["app"];

const Probe = () => {
  const runsQuery = useRunsQuery(ref);
  const deadlinesQuery = useDeadlinesQuery(ref);
  return (
    <>
      <output aria-label="runs">{runsQuery.data?.map((run) => run.id).join(",") ?? "-"}</output>
      <output aria-label="deadlines">{deadlinesQuery.data?.length ?? "-"}</output>
    </>
  );
};

const previewStatus = (app: App) =>
  app.queryClient.getQueryState(contestQueryKeys.catalogPreview(ref, TEST_USER.id))?.status;

const openCatalog = async (app: App) => {
  await app.account?.login({ login: TEST_USER.login, password: "fixture" });
  const mounted = render(
    <ContestAppProvider app={app} router={createMockRouter("/ejudge")}>
      <ContestsView />
    </ContestAppProvider>,
  );
  await waitFor(() => {
    expect(app.queryClient.isFetching()).toBe(0);
  });
  await waitFor(() => {
    expect(previewStatus(app)).toBe("success");
  });
  mounted.unmount();
};

const openScreen = (app: App) =>
  render(
    <ContestAppProvider app={app} router={createMockRouter("/ejudge")}>
      <Probe />
    </ContestAppProvider>,
  );

it("reuses runs and deadlines just before the catalog row turns one minute old", async () => {
  const start = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(start);
  const { app, loadDeadlines, loadRuns } = setup();
  try {
    await openCatalog(app);
    expect(loadRuns).toHaveBeenCalledOnce();
    expect(loadDeadlines).toHaveBeenCalledOnce();
    clock.mockReturnValue(start + 59_999);
    openScreen(app);
    // The seed keeps every run, not just the variant's: the screen filters on its own.
    expect(screen.getByLabelText("runs")).toHaveTextContent("7,9");
    expect(screen.getByLabelText("deadlines")).toHaveTextContent("1");
    // The screen's runs are as old as the row's read of them.
    expect(
      app.queryClient.getQueryState(contestQueryKeys.runs(ref, TEST_USER.id))?.dataUpdatedAt,
    ).toBe(
      app.queryClient.getQueryData<{ readStartedAt: number }>(
        contestQueryKeys.catalogPreview(ref, TEST_USER.id),
      )?.readStartedAt,
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(app.queryClient.isFetching()).toBe(0);
    expect(loadRuns).toHaveBeenCalledOnce();
    expect(loadDeadlines).toHaveBeenCalledOnce();
  } finally {
    clock.mockRestore();
    app.dispose();
  }
});

it("reads deadlines again when the catalog could not load them", async () => {
  const { app, loadDeadlines, loadRuns } = setup({ failDeadlines: true });
  try {
    await openCatalog(app);
    openScreen(app);
    await waitFor(() => {
      expect(screen.getByLabelText("runs")).toHaveTextContent("7,9");
    });
    await waitFor(() => {
      expect(loadDeadlines).toHaveBeenCalledTimes(2);
    });
    expect(loadRuns).toHaveBeenCalledOnce();
  } finally {
    app.dispose();
  }
});

it("reads the runs again after the catalog row went stale or was invalidated", async () => {
  const { app, loadRuns } = setup();
  try {
    await openCatalog(app);
    const key = contestQueryKeys.catalogPreview(ref, TEST_USER.id);
    app.queryClient.setQueryData(key, app.queryClient.getQueryData(key), {
      updatedAt: Date.now() - 60_000,
    });
    const stale = openScreen(app);
    await waitFor(() => {
      expect(loadRuns).toHaveBeenCalledTimes(2);
    });
    stale.unmount();
    app.queryClient.removeQueries({ queryKey: contestQueryKeys.runs(ref, TEST_USER.id) });
    app.queryClient.setQueryData(key, app.queryClient.getQueryData(key));
    // A new verdict invalidates the row the same way.
    await app.queryClient.invalidateQueries({ queryKey: key, exact: true, refetchType: "none" });
    openScreen(app);
    await waitFor(() => {
      expect(loadRuns).toHaveBeenCalledTimes(3);
    });
  } finally {
    app.dispose();
  }
});

it("does not reuse a preview read before the contest session ended", async () => {
  const { app, loadRuns } = setup();
  try {
    await openCatalog(app);
    const key = contestQueryKeys.catalogPreview(ref, TEST_USER.id);
    const preview = app.queryClient.getQueryData(key);
    await app.logout(ref);
    // A row that was still loading lands after the logout cleared the cache.
    app.queryClient.setQueryData(key, preview);
    await app.account?.enter(ref);
    openScreen(app);
    await waitFor(() => {
      expect(loadRuns).toHaveBeenCalledTimes(2);
    });
  } finally {
    app.dispose();
  }
});

it("does not reuse another user's preview", async () => {
  const { app, loadRuns } = setup();
  try {
    await openCatalog(app);
    const preview = app.queryClient.getQueryData(
      contestQueryKeys.catalogPreview(ref, TEST_USER.id),
    );
    await app.logoutAll();
    await app.account?.login({ login: otherUser.login, password: "fixture" });
    app.queryClient.setQueryData(contestQueryKeys.catalogPreview(ref, TEST_USER.id), preview);
    await app.account?.enter(ref);
    openScreen(app);
    await waitFor(() => {
      expect(loadRuns).toHaveBeenCalledTimes(2);
    });
  } finally {
    app.dispose();
  }
});

it("ages the seeded runs from when the row asked for them, not from when the row finished", async () => {
  const start = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(start);
  // The variant answers 60 seconds after the runs, which were read at the start.
  const { app, loadRuns } = setup({
    loadVariant: () => {
      clock.mockReturnValue(start + 60_000);
      return Promise.resolve([]);
    },
  });
  try {
    await openCatalog(app);
    openScreen(app);
    await waitFor(() => {
      expect(loadRuns).toHaveBeenCalledTimes(2);
    });
  } finally {
    clock.mockRestore();
    app.dispose();
  }
});

it("shows the catalog's newer result when returning to a contest with older cached runs", async () => {
  const start = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(start);
  const wrong: RunSummary = {
    id: runId("10"),
    problemId: mine.id,
    submittedAt: 1,
    verdict: { kind: "WA" },
  };
  const accepted: RunSummary = {
    id: runId("11"),
    problemId: mine.id,
    submittedAt: 2,
    verdict: { kind: "OK" },
  };
  const { app, loadRuns } = setup();
  loadRuns.mockResolvedValue([wrong]);
  try {
    await openCatalog(app);
    const first = openScreen(app);
    expect(screen.getByLabelText("runs")).toHaveTextContent("10");
    first.unmount();

    // 65 seconds later the catalog reads again and sees the accepted run.
    clock.mockReturnValue(start + 65_000);
    loadRuns.mockResolvedValue([wrong, accepted]);
    // Back in the catalog of the same session: its row is stale and reads again.
    const catalog = render(
      <ContestAppProvider app={app} router={createMockRouter("/ejudge")}>
        <ContestsView />
      </ContestAppProvider>,
    );
    await waitFor(() => {
      expect(loadRuns).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(app.queryClient.isFetching()).toBe(0);
    });
    catalog.unmount();

    // The screen's own read is slow: the catalog's result is shown meanwhile.
    loadRuns.mockReturnValue(new Promise(() => undefined));
    openScreen(app);
    expect(screen.getByLabelText("runs")).toHaveTextContent("10,11");
  } finally {
    clock.mockRestore();
    app.dispose();
  }
});

it("keeps a newer screen read or a submission's invalidation over the catalog row", () => {
  const { app } = setup();
  const key = contestQueryKeys.runs(ref, TEST_USER.id);
  const seed = {
    logoutEpoch: app.getLogoutEpoch(ref),
    readStartedAt: 1000,
    runs: runs.slice(0, 1),
    loadedDeadlines: undefined,
  };
  try {
    app.queryClient.setQueryData(key, runs, { updatedAt: 2000 });
    shareCatalogSeed(app, { ref, userId: TEST_USER.id }, seed);
    expect(app.queryClient.getQueryData(key)).toBe(runs);

    app.queryClient.setQueryData(key, runs, { updatedAt: 500 });
    void app.queryClient.invalidateQueries({ queryKey: key, refetchType: "none" });
    shareCatalogSeed(app, { ref, userId: TEST_USER.id }, seed);
    expect(app.queryClient.getQueryData(key)).toBe(runs);

    app.queryClient.setQueryData(key, runs, { updatedAt: 500 });
    shareCatalogSeed(app, { ref, userId: TEST_USER.id }, seed);
    expect(app.queryClient.getQueryData(key)).toEqual(runs.slice(0, 1));
  } finally {
    app.dispose();
  }
});
