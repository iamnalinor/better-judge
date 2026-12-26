import { expect } from "@playwright/test";

import { manifest } from "../../ejudge/stand-manifest";
import { full } from "../../live/participant";
import { ISOLATED, sandboxAccess } from "../isolation";
import { listRunIds, startLossyJudge } from "../lossy-judge";
import {
  clickBanner,
  enterProblem,
  openedApp,
  submitAndWait,
  test,
  uploadSolution,
} from "./browser";

test("opens a contest from the banner and gets a verdict", async ({ firefox, judge }) => {
  await clickBanner(firefox, judge);
  await openedApp(firefox);

  await enterProblem(firefox);
  for (const { name } of full.problems) {
    expect(await firefox.text()).toContain(name);
  }
  const marker = await uploadSolution(firefox);
  await firefox.click("button", "Запустить");
  await expect
    .poll(
      async () =>
        await firefox.run(
          `const frame = document.querySelector('iframe[src$="/bj/runner/sandbox.html"]');
           return [frame?.getAttribute("sandbox"), frame?.contentDocument];`,
        ),
    )
    .toEqual(["allow-scripts", null]);
  // Each Python test gets a new sandbox, and none is left after the last one.
  await expect(async () => {
    expect(await firefox.inSandbox(`return await (${sandboxAccess.toString()})();`)).toEqual(
      ISOLATED,
    );
  }).toPass({ timeout: 40_000 });
  await expect
    .poll(
      async () =>
        await firefox.run(
          `const panel = [...document.querySelectorAll("[role=tabpanel]")]
             .find((e) => e.innerText.includes("Получено"));
           return panel?.innerText.trim().slice(0, 2);`,
        ),
      { timeout: 40_000 },
    )
    .toBe("OK");
  await submitAndWait(firefox, marker);

  const stored = await firefox.run(
    `const { local, session } = browser.storage;
       return JSON.stringify([await local.get(null), await session.get(null),
         Object.entries(localStorage), Object.entries(sessionStorage), location.href]);`,
  );
  if (typeof stored !== "string" || !Array.isArray(JSON.parse(stored))) {
    throw new TypeError("Missing storage snapshot");
  }
  expect(
    hasStoredSession(stored) || manifest.users.some((user) => stored.includes(user.password)),
  ).toBe(false);
});

for (const { hasInterimReply, lost, copies, title } of [
  {
    title: "a server that answers 100 Continue gets a dropped submission once",
    hasInterimReply: true,
    lost: "every reply",
    copies: [1],
  },
  {
    title: "the first run is shown after losing the first response, with or without a retry",
    hasInterimReply: false,
    lost: "first reply",
    copies: [1, 2],
  },
  {
    title: "the first run is shown even if every response is lost",
    hasInterimReply: false,
    lost: "every reply",
    copies: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  },
] as const) {
  test(title, async ({ firefox, judge }) => {
    const proxy = await startLossyJudge(judge, { hasInterimReply, lost });
    try {
      const before = await listRunIds(judge);
      await clickBanner(firefox, proxy.origin);
      await openedApp(firefox);
      await enterProblem(firefox);
      await submitAndWait(firefox, await uploadSolution(firefox));
      expect(copies).toContain(proxy.copies());
      expect(await listRunIds(judge)).toHaveLength(before.length + 1);
    } finally {
      proxy.close();
    }
  });
}
