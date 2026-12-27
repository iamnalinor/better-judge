import { JSDOM } from "jsdom";
import { env } from "node:process";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { limitedStand } from "./limited-stand.ts";
import { participant, solution } from "./recovery-participant.ts";

beforeAll(() => {
  const dom = new JSDOM();
  vi.stubGlobal("document", dom.window.document);
  vi.stubGlobal("DOMParser", dom.window.DOMParser);
  return () => {
    dom.window.close();
    vi.unstubAllGlobals();
  };
});

const until = async (time: number): Promise<void> => {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, Math.max(0, time - Date.now()));
  });
};
/** Late enough for the repeat to come after the limit within the timeout of one request. */
const JUST_BEFORE = 3000;

// The limits take effect one after another: time runs in the container while the tests go.
describe.each([
  { version: "v3.10.3", image: env["EJ_IMAGE_3_10_3"] },
  { version: "v3.14.0", image: env["EJ_IMAGE_3_14_0"] },
])("a repeat after a limit on $version", ({ image }) => {
  let stand: Awaited<ReturnType<typeof limitedStand>> | undefined;
  beforeAll(async () => {
    if (image !== undefined) {
      stand = await limitedStand(image);
    }
  }, 60_000);
  afterAll(async () => {
    await stand?.remove();
  }, 60_000);

  it.skipIf(image === undefined).each([
    { login: "bj-alice", problem: "1", symbol: "ERR_PROB_TOO_MANY_ATTEMPTS", earlier: 0 },
    { login: "bj-carol", problem: "3", symbol: "ERR_RUN_QUOTA_EXCEEDED", earlier: 1 },
    {
      login: "bj-bob",
      problem: "2",
      symbol: "ERR_PROB_DEADLINE_EXPIRED",
      earlier: 0,
      limit: "deadline",
    },
    {
      login: "bj-bob",
      problem: "3",
      symbol: "ERR_CONTEST_ALREADY_FINISHED",
      earlier: 0,
      limit: "finish",
    },
  ] as const)(
    "finds the only run behind $symbol",
    async ({ login, problem, symbol, earlier, ...rest }) => {
      if (stand === undefined) {
        throw new Error("Missing limited stand");
      }
      const time = "limit" in rest ? stand[rest.limit] : undefined;
      const { proxy, session, actions, ids, close } = await participant(stand.base, {
        contestId: "1",
        login,
      });
      try {
        for (let i = 0; i < earlier; i++) {
          await session.submit(solution(problem));
        }
        const before = await ids(problem);
        if (time !== undefined) {
          if (time - Date.now() <= JUST_BEFORE) {
            throw new Error(`Scheduled ${symbol} limit passed before submission started`);
          }
          await until(time - JUST_BEFORE);
        }
        const input = solution(problem);
        proxy.failNext(
          time === undefined
            ? "repeat"
            : async () => {
                await until(time + 1000);
              },
        );
        const { runId } = await session.submit(input);
        expect(proxy.errors).toEqual([]);
        expect(proxy.submissions).toHaveLength(2);
        expect(proxy.submissions[0]).toMatch(/"run_id"\s*:\s*\d/u);
        expect(proxy.submissions[1]).toContain(`"${symbol}"`);
        expect(before).not.toContain(runId);
        expect(await ids(problem)).toEqual([runId, ...before]);
        expect((await session.run(runId)).source).toBe(input.source);

        const sent = actions.length;
        await expect(session.submit(input)).rejects.toThrow(symbol);
        expect(actions.slice(sent)).toEqual(["submit-run", "list-runs-json"]);

        // A new session has not seen that run and tells it from a new one by time alone.
        await until(Date.now() + 2100);
        const other = await participant(stand.base, { contestId: "1", login });
        try {
          await expect(other.session.submit(input)).rejects.toThrow(symbol);
          expect(other.actions).toEqual(["submit-run", "list-runs-json"]);
          expect(await other.ids(problem)).toEqual([runId, ...before]);
        } finally {
          await other.close();
        }
      } finally {
        await close();
      }
    },
    60_000,
  );
});
