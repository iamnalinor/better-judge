import { act, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { type ContestSession, problemId } from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";
import { ContestsView } from "@better-judge/ui/screens";

import { formatShortDate } from "../src/screens/parts/format.ts";
import {
  useDeadlinesQuery,
  useStandingsAvailability,
  useStandingsQuery,
  useVariantQuery,
} from "../src/screens/parts/session-queries.ts";
import {
  createMockProvider,
  createMockRouter,
  createMockSession,
  TEST_CONTEST_REF as ref,
  TEST_INSTANCE,
  TEST_USER,
} from "./support/mock-provider.ts";

const setup = () => {
  const listeners = new Set<() => void>();
  let version = 1;
  const at = Date.now() + 172_800_000;
  const deadlines = () => [{ at: at + version * 86_400_000, title: "Дедлайн" }];
  const native = vi.fn(() => Promise.resolve(deadlines()));
  const isAvailable = vi.fn(() => Promise.resolve(true));
  const table = vi.fn(() =>
    Promise.resolve({ rows: [], problems: [], virtual: false, frozen: false }),
  );
  const variant = vi.fn(() => Promise.resolve([problemId(String(version))]));
  const session = (id: string): ContestSession => ({
    ...createMockSession({ ref: { ...ref, contestId: id } }),
    publication: {
      subscribe: (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      snapshot: () => ({ version, publishedVersion: version }),
      selectDeadlines: deadlines,
      retry: () => Promise.resolve(),
    },
    deadlines: { load: native },
    standings: { load: table, isAvailable },
    variant: { load: variant },
  });
  const enter = vi.fn((id: string) => Promise.resolve(session(id)));
  const app = createContestApp({
    instance: TEST_INSTANCE,
    provider: {
      ...createMockProvider(),
      account: {
        login: () =>
          Promise.resolve({
            user: TEST_USER,
            enter,
            logout: () => Promise.resolve(),
            catalog: {
              load: () =>
                Promise.resolve(
                  [ref, { ...ref, contestId: "77" }].map((item) => ({
                    ref: item,
                    title: item.contestId,
                  })),
                ),
            },
          }),
      },
    },
  });
  const update = () => {
    version += 1;
    for (const listener of listeners) {
      listener();
    }
  };
  return { session, app, update, enter, isAvailable, table, native, variant, at };
};

const Probe = () => {
  const variant = useVariantQuery(ref);
  const query = useDeadlinesQuery(ref);
  useStandingsAvailability(ref);
  useStandingsQuery(ref, []);
  return (
    <output>
      {variant.data?.[0]} {query.data?.[0]?.at}
    </output>
  );
};

it("updates both visible rows without entering again or querying native deadlines", async () => {
  const { app, enter, native, update, at, variant } = setup();
  await app.account?.login({ login: TEST_USER.login, password: "fixture" });
  render(
    <ContestAppProvider app={app} router={createMockRouter("/ejudge")}>
      <ContestsView />
    </ContestAppProvider>,
  );
  expect(await screen.findAllByText(formatShortDate(at + 86_400_000))).toHaveLength(2);
  const calls = variant.mock.calls.length;
  act(update);
  await waitFor(() => {
    expect(screen.getAllByText(formatShortDate(at + 172_800_000))).toHaveLength(2);
  });
  await waitFor(() => {
    expect(variant.mock.calls.length).toBeGreaterThan(calls);
  });
  expect(enter).toHaveBeenCalledTimes(2);
  expect(native).toHaveBeenCalledTimes(2);
  app.dispose();
});

it("observes every published dependency without repeating the judge status or deadline read", async () => {
  const { app, session, update, at, isAvailable, table, native } = setup();
  await app.account?.login({ login: TEST_USER.login, password: "fixture" });
  const active = session(ref.contestId);
  const status = vi.fn(active.status);
  app.setSession({ ...active, status });
  render(
    <ContestAppProvider app={app} router={createMockRouter("/ejudge")}>
      <Probe />
    </ContestAppProvider>,
  );
  await screen.findByText(`1 ${at + 86_400_000}`);
  act(update);
  await screen.findByText(`2 ${at + 172_800_000}`);
  expect(isAvailable).toHaveBeenCalledTimes(2);
  expect(table).toHaveBeenCalledTimes(2);
  expect(native).toHaveBeenCalledOnce();
  expect(status).toHaveBeenCalledOnce();
  app.dispose();
});
