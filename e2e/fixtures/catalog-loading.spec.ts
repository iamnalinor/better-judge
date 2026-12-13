import { expect, type Page, test } from "@playwright/test";

const FIXTURE_TARGET = "3.14.0";
const mockContestResponses = async (
  page: Page,
  {
    restore,
    runs,
    runRows = [],
    firstCatalogFailure,
  }: {
    readonly restore?: Promise<boolean>;
    readonly runs?: Promise<boolean>;
    readonly firstCatalogFailure?: number;
    readonly runRows?: readonly {
      readonly run_id: number;
      readonly prob_id: number;
      readonly status: number;
      readonly run_time: number;
    }[];
  } = {},
) => {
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
  }, FIXTURE_TARGET);
  const contests = [77, 102, 103, 104].map((id) => ({ id, name: `Fixture contest ${id}` }));
  let hasReadCatalog = false;
  await page.route("**/cgi-bin/**", async (route) => {
    const form = new URLSearchParams(route.request().postData() ?? "");
    const action = form.get("action") ?? new URL(route.request().url()).searchParams.get("action");
    const id = Number(form.get("contest_id") ?? 77);
    const result = {
      "user-contests-json": { contests },
      "login-json": {
        SID: "aaaaaaaaaaaaaaaa",
        EJSID: "bbbbbbbbbbbbbbbb",
        user_id: 1,
        user_login: "test-account",
        user_name: "Test Account",
      },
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
      "list-runs-json": { runs: runRows },
      "run-status-json": { run: runRows[0] },
    };
    if (action === "user-contests-json") {
      await restore;
      if (!hasReadCatalog && firstCatalogFailure !== undefined) {
        hasReadCatalog = true;
        await route.fulfill({ status: firstCatalogFailure, body: "private fixture reply" });
        return;
      }
    } else if (action === "list-runs-json") {
      await runs;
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
};

for (const viewport of [
  { width: 1440, height: 950 },
  { width: 390, height: 844 },
]) {
  test(`a saved account keeps the first catalog row in place at ${viewport.width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewport);
    const restore = Promise.withResolvers<boolean>();
    const runs = Promise.withResolvers<boolean>();
    await mockContestResponses(page, { restore: restore.promise, runs: runs.promise });

    await page.goto(`/?provider=ejudge&target=${FIXTURE_TARGET}`, { waitUntil: "commit" });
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

test("shows the full submission number at desktop and mobile widths", async ({ page }) => {
  const id = 2_147_483_647;
  await mockContestResponses(page, {
    runRows: [{ run_id: id, prob_id: 1, status: 0, run_time: 1 }],
  });
  for (const path of ["/contests/77/runs?", "/contests/77/problem/1?tab=runs&"]) {
    await page.goto(`${path}provider=ejudge&target=${FIXTURE_TARGET}`);
    const number = page.getByText(String(id), { exact: true });
    await expect(number).toBeVisible();
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await number.evaluate(async (element) => {
        await element.ownerDocument.fonts.ready;
      });
      // Media queries and FadingText's resize observer settle after the viewport changes.
      await expect
        .poll(
          async () =>
            await number.evaluate((element) => {
              const range = document.createRange();
              range.selectNodeContents(element);
              const rects = [...range.getClientRects()];
              const cell = element.getBoundingClientRect();
              const style = getComputedStyle(element);
              return {
                cellWidth: cell.width,
                digitsWidth: range.getBoundingClientRect().width,
                fits: rects.length > 0 && rects.every((rect) => rect.right <= cell.right + 1),
                font: style.font,
                mask: style.maskImage,
                textOverflow: style.textOverflow,
              };
            }),
          { message: `The full ID should fit at ${path} (${width}px)` },
        )
        .toMatchObject({ fits: true, mask: "none", textOverflow: "clip" });
    }
  }
});

test("shows a copyable restore failure and retries the same direct link", async ({
  context,
  page,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await mockContestResponses(page, { firstCatalogFailure: 503 });
  const path = `/contests/77/runs?provider=ejudge&target=${FIXTURE_TARGET}`;
  await page.goto(path);
  await expect(
    page.getByRole("heading", { name: "Не удалось восстановить вход в eJudge" }),
  ).toBeVisible();
  const diagnostic = page.locator("code").filter({ hasText: /HTTP 503/u });
  await expect(diagnostic).not.toContainText("Не удалось восстановить вход в eJudge");
  await expect(diagnostic).toContainText("user-contests-json");
  await expect(diagnostic).not.toContainText("private fixture reply");
  await page.getByRole("button", { name: "Скопировать ошибку" }).click();
  await expect
    .poll(
      async () => await page.evaluate(async () => await globalThis.navigator.clipboard.readText()),
    )
    .toBe(await diagnostic.textContent());
  await expect(page).toHaveURL(/\/contests\/77\/runs\?/u);
  await page.setViewportSize({ width: 320, height: 844 });
  const retry = page.getByRole("button", { name: "Повторить", exact: true });
  const signIn = page.getByRole("link", { name: "Войти заново", exact: true });
  const icon = retry.locator("svg");
  await expect(icon).toHaveAttribute("aria-hidden", "true");
  await expect(icon).toHaveAttribute("width", "16");
  const button = await retry.boundingBox();
  const next = await signIn.boundingBox();
  if (button === null || next === null) {
    throw new Error("Restore actions must remain visible on a narrow screen");
  }
  expect(button.x).toBeGreaterThanOrEqual(0);
  expect(button.x + button.width).toBeLessThanOrEqual(next.x);
  expect(next.x + next.width).toBeLessThanOrEqual(320);
  await retry.click();
  await expect(page.getByRole("heading", { name: "Мои посылки" })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/contests/77/runs");
});

test("manual sign-in returns to the same submission and anchor after restore failure", async ({
  page,
}) => {
  const id = 2_147_483_647;
  await mockContestResponses(page, {
    firstCatalogFailure: 503,
    runRows: [{ run_id: id, prob_id: 1, status: 0, run_time: 1 }],
  });
  const path = `/contests/77/problem/1?provider=ejudge&target=${FIXTURE_TARGET}&tab=runs&run=${id}#fixture-anchor`;
  await page.goto(path);
  const signIn = page.getByRole("link", { name: "Войти заново", exact: true });
  const href = await signIn.getAttribute("href");
  expect(href === null ? null : new URL(href, page.url()).searchParams.get("next")).toBe(path);
  await signIn.click();
  await page.getByLabel("Логин", { exact: true }).fill("test-account");
  await page.getByLabel("Пароль", { exact: true }).fill("fixture-password");
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(new URL(path, page.url()).href);
  await expect(page.getByRole("link", { name: "Страница посылки" })).toBeVisible();
});
