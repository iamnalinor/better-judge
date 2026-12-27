import { JSDOM } from "jsdom";
import { env } from "node:process";
import { beforeAll, describe, expect, it, vi } from "vitest";

// eslint-disable-next-line import-x/no-relative-packages -- The Docker seed owns the live stand manifest.
import manifest from "../../../../docker/ejudge/seed/manifest.json";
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

const [full, minimal] = manifest.contests;
if (full === undefined || minimal === undefined) {
  throw new Error("Missing contest seed");
}
const repeated = "Такое же решение уже отправлено раньше, повторная посылка не создана";

describe.each([
  { version: "v3.10.3", base: env["EJ_BASE_3_10_3"] },
  { version: "v3.14.0", base: env["EJ_BASE_3_14_0"] },
])("a lost submission receipt on $version", ({ base }) => {
  it.skipIf(base === undefined).each([
    ["drop", 1],
    ["repeat", 2],
  ] as const)(
    "finds the only run after %s",
    async (fault, copies) => {
      const { proxy, session, ids, close } = await participant(base ?? "", { contestId: full.id });
      try {
        const before = await ids();
        const input = solution();
        proxy.failNext(fault);
        const { runId } = await session.submit(input);
        expect(proxy.errors).toEqual([]);
        expect(proxy.submissions).toHaveLength(copies);
        expect(proxy.submissions[0]).toMatch(/"run_id"\s*:\s*\d/u);
        expect(proxy.submissions.slice(1).join("")).toMatch(
          fault === "repeat" ? /ERR_DUPLICATE_SUBMIT/u : /^$/u,
        );
        expect(before).not.toContain(runId);
        expect((await ids()).filter((id) => !before.includes(id))).toEqual([runId]);
        expect((await session.run(runId)).source).toBe(input.source);
        // A repeat by the participant names no run, although the recovered one is seconds old.
        await expect(session.submit(input)).rejects.toMatchObject({ userMessage: repeated });
        expect(await ids()).toHaveLength(before.length + 1);
      } finally {
        await close();
      }
    },
    30_000,
  );

  it.skipIf(base === undefined)(
    "tells an earlier run of another session from a new one",
    async () => {
      const first = await participant(base ?? "", { contestId: full.id });
      try {
        const second = await participant(base ?? "", { contestId: full.id });
        try {
          const input = solution();
          const old = await first.session.submit(input);
          await new Promise((resolve) => setTimeout(resolve, 2100));
          await expect(second.session.submit(input)).rejects.toMatchObject({
            message: "protocol (ERR_DUPLICATE_SUBMIT)",
            userMessage: repeated,
          });
          await second.session.submit(solution());
          const before = await second.ids();
          second.proxy.failNext("drop");
          const { runId } = await second.session.submit(input);
          expect(second.proxy.errors).toEqual([]);
          expect(runId).not.toBe(old.runId);
          expect((await second.ids()).filter((id) => !before.includes(id))).toEqual([runId]);
        } finally {
          await second.close();
        }
      } finally {
        await first.close();
      }
    },
    30_000,
  );

  it.skipIf(base === undefined)(
    "does not guess when the contest hides sources",
    async () => {
      const { proxy, session, ids, close } = await participant(base ?? "", {
        contestId: minimal.id,
      });
      try {
        const before = await ids();
        proxy.failNext("drop");
        await expect(session.submit(solution())).rejects.toMatchObject({
          kind: "submitOutcomeUnknown",
        });
        proxy.failNext("repeat");
        await expect(session.submit(solution())).rejects.toMatchObject({
          message: "protocol (ERR_DUPLICATE_SUBMIT)",
          userMessage: "Такое же решение уже есть на сервере. Проверь список посылок.",
        });
        expect(await ids()).toHaveLength(before.length + 2);
      } finally {
        await close();
      }
    },
    30_000,
  );
});
