import { JSDOM } from "jsdom";
import { env } from "node:process";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { problemId } from "@better-judge/contract";

// eslint-disable-next-line import-x/no-relative-packages -- The Docker seed owns the live stand manifest.
import manifest from "../../../../docker/ejudge/seed/manifest.json";
import { participant } from "./recovery-participant.ts";

beforeAll(() => {
  const dom = new JSDOM();
  vi.stubGlobal("document", dom.window.document);
  vi.stubGlobal("DOMParser", dom.window.DOMParser);
  return () => {
    dom.window.close();
    vi.unstubAllGlobals();
  };
});

const [full] = manifest.contests;
if (full === undefined) {
  throw new Error("Missing contest seed");
}

describe.each([
  { version: "v3.10.3", base: env["EJ_BASE_3_10_3"] },
  { version: "v3.14.0", base: env["EJ_BASE_3_14_0"] },
])("questions to the jury on $version", ({ base }) => {
  it.skipIf(base === undefined)(
    "stores a question once, also when its reply is lost",
    { timeout: 30_000 },
    async () => {
      const { proxy, session, close } = await participant(base ?? "", { contestId: full.id });
      try {
        const { clars } = session;
        if (clars?.ask === undefined) {
          throw new Error("Missing questions");
        }
        const { canAsk, messages } = await clars.list();
        expect(canAsk).toBe(true);
        const known = new Set(messages.map(({ id }) => id));
        const marker = crypto.randomUUID();
        const body = `Число может быть «0» & <1>?\n> ${marker}`;
        await clars.ask({ problemId: problemId("2"), subject: "Про ноль", body });
        proxy.failNext("drop");
        await clars.ask({ body });
        expect(proxy.submissions).toHaveLength(1);

        const own = (await clars.list()).messages.filter(({ id }) => !known.has(id));
        expect(own).toMatchObject([
          { kind: "question", isAnswered: false, isUnread: false },
          { kind: "question", problemId: "2", subject: "Про ноль" },
        ]);
        expect(own).toHaveLength(2);
        expect(own[0]).not.toHaveProperty("problemId");
        for (const { id } of own) {
          const message = await clars.read(id);
          expect(message.body.trimEnd()).toBe(body);
          expect(message.quote).toBeUndefined();
        }
        await expect(clars.ask({ body: "ы".repeat(600) })).rejects.toMatchObject({
          kind: "forbidden",
          code: "ERR_CLAR_QUOTA_EXCEEDED",
        });
      } finally {
        await close();
      }
    },
  );
});
