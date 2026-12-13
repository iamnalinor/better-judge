import { expect, test } from "@playwright/test";

for (const viewport of [
  { width: 1440, height: 950 },
  { width: 390, height: 844 },
]) {
  test(`a saved account keeps the first catalog row in place at ${viewport.width}px`, async ({
    page,
  }, testInfo) => {
    const target = testInfo.project.name.slice(1);
    await page.setViewportSize(viewport);
    await page.addInitScript((stand) => {
      const instance = [location.origin, `/ejudge/${stand}/cgi-bin/new-client`];
      const key = `bj:mock:account:${JSON.stringify(instance)}`;
      sessionStorage.setItem(
        key,
        JSON.stringify({
          user: { id: "1", login: "test-account", displayName: "Test Account" },
          pair: { SID: "aaaaaaaaaaaaaaaa", EJSID: "bbbbbbbbbbbbbbbb" },
        }),
      );
    }, target);
    const restore = Promise.withResolvers<boolean>();
    const runs = Promise.withResolvers<boolean>();
    const contests = [77, 102, 103, 104].map((id) => ({ id, name: `Fixture contest ${id}` }));
    await page.route("**/cgi-bin/**", async (route) => {
      const form = new URLSearchParams(route.request().postData() ?? "");
      const action =
        form.get("action") ?? new URL(route.request().url()).searchParams.get("action");
      const id = Number(form.get("contest_id") ?? 77);
      const result = {
        "user-contests-json": { contests },
        "enter-contest-json": {
          contest_id: id,
          SID: "cccccccccccccccc",
          EJSID: "dddddddddddddddd",
          user_id: 1,
          user_login: "test-account",
          user_name: "Test Account",
        },
        "contest-status-json": {
          contest: { id, name: `Fixture contest ${id}`, is_started: true },
          problems: [{ id: 1, short_name: "A" }],
        },
        "problem-status-json": {
          problem: { id: 1, short_name: "A" },
          problem_status: { is_viewable: true, is_submittable: true },
        },
        "list-runs-json": { runs: [] },
      };
      if (action === "user-contests-json") {
        await restore.promise;
      } else if (action === "list-runs-json") {
        await runs.promise;
      }
      const payload = Object.entries(result).find(([name]) => name === action)?.[1];
      if (payload === undefined) {
        await route.fulfill({
          contentType: "text/html",
          body: '<div class="main_phrase">Test Account [Fixture contest]: Contest status</div>',
        });
      } else {
        await route.fulfill({ json: { ok: true, result: payload } });
      }
    });

    await page.goto(`/?provider=ejudge&target=${target}`, { waitUntil: "commit" });
    const skeleton = page.getByRole("status", { name: "Загрузка контестов" });
    const row = page.locator("#main-content .bj-row").first();
    try {
      await expect(skeleton).toBeVisible({ timeout: 2500 });
      await expect(skeleton.locator(".bj-row")).toHaveCount(4);
      const entryBounds = await row.boundingBox();
      await page.screenshot({ path: testInfo.outputPath("restore.png") });
      restore.resolve(true);
      await expect(page.getByRole("status", { name: "Загрузка задач" }).first()).toBeVisible();
      expect(await row.boundingBox()).toEqual(entryBounds);
      await page.screenshot({ path: testInfo.outputPath("statuses.png") });
      runs.resolve(true);
      await expect(page.getByRole("link", { name: /Задача A/u }).first()).toBeVisible();
      expect(await row.boundingBox()).toEqual(entryBounds);
      await expect(page.locator("input[autocomplete=current-password]")).toHaveCount(0);
      await page.screenshot({ path: testInfo.outputPath("loaded.png") });

      await page.reload({ waitUntil: "commit" });
      await expect(page.getByRole("link", { name: /Задача A/u }).first()).toBeVisible();
      expect(await row.boundingBox()).toEqual(entryBounds);
    } finally {
      restore.resolve(true);
      runs.resolve(true);
    }
  });
}
