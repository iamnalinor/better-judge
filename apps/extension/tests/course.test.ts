import { QueryClient } from "@tanstack/react-query";
import { describe, expect, test, vi } from "vitest";

import type { ContestSession } from "@better-judge/contract";

import { contestQueryKeys } from "@better-judge/ui";

import { refreshGroup } from "../src/app/course.ts";

const instance = { origin: "https://judge.example", entryPath: "/cgi-bin/new-client" };
const ref = { instance, contestId: "840" };
const user = { id: "2", login: "hse26101991", displayName: "Тестов Альфа Бета" };

const setup = (isExpired: boolean, answer: Promise<boolean>) => {
  const state = { isExpired };
  const isAvailable = vi.fn(async () => {
    const hasRows = await answer;
    state.isExpired = false;
    return hasRows;
  });
  const queryClient = new QueryClient();
  const keys = [
    contestQueryKeys.deadlines(ref, user.id),
    contestQueryKeys.standings(ref, user.id, 3),
    contestQueryKeys.status(ref, user.id),
  ];
  for (const key of keys) {
    queryClient.setQueryData(key, []);
  }
  const session = { ref, user, standings: { isAvailable } } as unknown as ContestSession;
  const refresh = async () => {
    await refreshGroup(
      { getSession: () => session, queryClient },
      { isGroupExpired: () => state.isExpired },
      ref,
    );
  };
  const stale = () => keys.map((key) => queryClient.getQueryState(key)?.isInvalidated);
  return { isAvailable, refresh, stale };
};

describe("refreshGroup", () => {
  test("asks again for everything that comes from the group page", async () => {
    const { refresh, stale } = setup(true, Promise.resolve(true));
    await refresh();
    expect(stale()).toEqual([true, true, false]);
  });

  test("leaves a fresh group alone", async () => {
    const { isAvailable, refresh, stale } = setup(false, Promise.resolve(true));
    await refresh();
    expect(isAvailable).not.toHaveBeenCalled();
    expect(stale()).toEqual([false, false, false]);
  });

  test("keeps the known data while the course site is down", async () => {
    const { refresh, stale } = setup(true, Promise.reject(new Error("HTTP 503")));
    await refresh();
    expect(stale()).toEqual([false, false, false]);
  });
});
