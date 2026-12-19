import { QueryClient, type QueryFunction, QueryObserver } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";

import { contestQueryKeys } from "../src/app/query-keys.ts";
import { holdReadsInFlight } from "../src/screens/workspace/workspace-entry.ts";
import { TEST_CONTEST_REF } from "./support/mock-provider.ts";

const queryKey = [...contestQueryKeys.contestScope(TEST_CONTEST_REF), "status"];

afterEach(() => {
  vi.useRealTimers();
});

/** A screen starts a read and unmounts while it runs, as the entry redirect does. */
const leaveDuringRead = (queryFn: QueryFunction<string>) => {
  // Hosts may narrow re-renders to data, which must not keep the hold forever.
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, notifyOnChangeProps: ["data"] } },
  });
  const screenObserver = new QueryObserver(client, { queryKey, queryFn });
  const leave = screenObserver.subscribe(() => undefined);
  holdReadsInFlight(client, TEST_CONTEST_REF);
  leave();
  const query = client.getQueryCache().find({ queryKey });
  if (query === undefined) {
    throw new Error("The screen did not start its read");
  }
  return { client, query };
};

it("holds a read until it succeeds", async () => {
  const gate = Promise.withResolvers<string>();
  const { query } = leaveDuringRead(async () => await gate.promise);
  expect(query.getObserversCount()).toBe(1);
  gate.resolve("status");
  await vi.waitFor(() => {
    expect(query.getObserversCount()).toBe(0);
  });
  expect(query.state.data).toBe("status");
});

it("lets go after an error and keeps the read repeatable", async () => {
  const gate = Promise.withResolvers<string>();
  const queryFn = vi.fn(async () => await gate.promise);
  const { query } = leaveDuringRead(queryFn);
  gate.reject(new Error("offline"));
  await vi.waitFor(() => {
    expect(query.getObserversCount()).toBe(0);
  });
  expect(query.state.status).toBe("error");
  queryFn.mockResolvedValue("status");
  await expect(query.fetch()).resolves.toBe("status");
  expect(queryFn).toHaveBeenCalledTimes(2);
});

it("lets go when the read is cancelled", async () => {
  const { client, query } = leaveDuringRead(async () => await new Promise<string>(() => undefined));
  await client.cancelQueries({ queryKey });
  await vi.waitFor(() => {
    expect(query.getObserversCount()).toBe(0);
  });
});

it("lets go of a read that hangs after Back leaves nobody to join it", async () => {
  vi.useFakeTimers();
  const { query } = leaveDuringRead(
    async ({ signal }) =>
      await new Promise<string>((_resolve, reject) => {
        signal.addEventListener("abort", () => {
          reject(new Error("aborted"));
        });
      }),
  );
  expect(query.getObserversCount()).toBe(1);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(query.getObserversCount()).toBe(0);
  expect(query.state.fetchStatus).toBe("idle");
});
