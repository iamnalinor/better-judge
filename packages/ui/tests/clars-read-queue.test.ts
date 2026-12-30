import { QueryClient } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";

import { readInTurn } from "../src/screens/parts/clars-read-queue.ts";

it("does not grant a seventh slot when a waiting reader aborts", async () => {
  const scope = { client: new QueryClient(), key: ["one"] };
  const gate = Promise.withResolvers<undefined>();
  const read = vi.fn(async () => {
    await gate.promise;
  });
  const controllers = Array.from({ length: 8 }, () => new AbortController());
  const reads = controllers.map(({ signal }) => readInTurn(scope, signal, read));
  controllers.at(6)?.abort();
  await expect(reads.at(6)).rejects.toMatchObject({ name: "AbortError" });
  expect(read).toHaveBeenCalledTimes(6);
  gate.resolve(undefined);
  await Promise.allSettled(reads);
  expect(read).toHaveBeenCalledTimes(7);
});

it("rejects before even reading the queue key for an aborted signal", async () => {
  const key = Object.assign(["one"], { toJSON: vi.fn() });
  await expect(
    readInTurn({ client: new QueryClient(), key }, AbortSignal.abort(), vi.fn()),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(key.toJSON).not.toHaveBeenCalled();
});
