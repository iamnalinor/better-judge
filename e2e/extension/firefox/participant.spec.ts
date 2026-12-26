import { expect } from "@playwright/test";

import { manifest } from "../../ejudge/stand-manifest";
import { full } from "../../live/participant";
import { ISOLATED, sandboxAccess } from "../isolation";
import { listRunIds, startLossyJudge } from "../lossy-judge";
import { BANNER_BUTTON_OFFSET } from "../stand";
import { hasStoredSession } from "../stored-secrets";
import { appUrl, enterProblem, type Firefox, submitAndWait, test, uploadSolution } from "./browser";

test("opens a contest from the banner and gets a verdict", async ({ firefox, judge }) => {
  const hasBanner = async () =>
    await firefox.run("return document.querySelector('better-judge-banner') !== null;");
  await expect
    .poll(async () => {
      await firefox.open(`${judge}/cgi-bin/new-client?contest_id=${full.id}`);
      return await hasBanner();
    })
    .toBe(true);
  // The shadow root is closed, so the test clicks where the button is drawn.
  const [x, y] = (await firefox.run(
    `const box = document.querySelector("better-judge-banner").getBoundingClientRect();
     return [Math.round(box.x + args[0]), Math.round(box.y + box.height / 2)];`,
    BANNER_BUTTON_OFFSET,
  )) as [number, number];
  await firefox.command("WebDriver:PerformActions", {
    actions: [
      {
        type: "pointer",
        id: "mouse",
        parameters: { pointerType: "mouse" },
        actions: [
          { type: "pointerMove", x, y },
          { type: "pointerDown", button: 0 },
          { type: "pointerUp", button: 0 },
        ],
      },
    ],
  });
  const openedApp = async () =>
    String(
      await firefox.runInChrome(
        "return gBrowser.tabs.map((t) => t.linkedBrowser.currentURI.spec).find((url) => url.includes('/app.html')) ?? '';",
      ),
    );
  await expect.poll(openedApp).toContain(`contest=${full.id}`);
  // Marionette cannot switch to a tab opened by an extension, so the first tab goes on with its address.
  await firefox.open(await openedApp());
  await firefox.runInChrome("gBrowser.selectedTab = gBrowser.tabs[0];");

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
  expect(await firefox.inSandbox(`return await (${sandboxAccess.toString()})();`)).toEqual(
    ISOLATED,
  );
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

/** Firefox 128 never sends a dropped POST again, a current one does. */
const canRepeatRequests = async (firefox: Firefox): Promise<boolean> =>
  (await firefox.runInChrome("return parseInt(Services.appinfo.version, 10) > 128;")) === true;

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
  test(title, async ({ extensionUrl, firefox, judge }) => {
    const proxy = await startLossyJudge(judge, { hasInterimReply, lost });
    try {
      const before = await listRunIds(judge);
      await firefox.open(appUrl(extensionUrl, proxy.origin));
      await enterProblem(firefox);
      await submitAndWait(firefox, await uploadSolution(firefox));
      expect((await canRepeatRequests(firefox)) ? copies : [1]).toContain(proxy.copies());
      expect(await listRunIds(judge)).toHaveLength(before.length + 1);
    } finally {
      proxy.close();
    }
  });
}
