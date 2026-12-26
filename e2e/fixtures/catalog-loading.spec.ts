import { expect, type Page, type Route, test } from "@playwright/test";

const FIXTURE_TARGET = "3.14.0";
/** A reply no screen may ever show: it stands for everything the judge keeps to itself. */
const PRIVATE_REPLY = "private fixture reply";

type RunRow = {
  readonly run_id: number;
  readonly prob_id: number;
  readonly status: number;
  readonly run_time: number;
};

type JudgeOptions = {
  /** Holds the first catalog read until it resolves. */
  readonly restore?: Promise<boolean>;
  /** Holds every read of the runs list until it resolves. */
  readonly runs?: Promise<boolean>;
  readonly runRows?: readonly RunRow[];
  /** Status of the first catalog read; the next one succeeds. */
  readonly firstCatalogFailure?: number;
  /** Status of every attempt to enter a contest with the saved account. */
  readonly enterFailure?: number;
};

const USER = { user_id: 1, user_login: "test-account", user_name: "Test Account" };
const IDENTITY = { SID: "aaaaaaaaaaaaaaaa", EJSID: "bbbbbbbbbbbbbbbb" };

/** What one scenario's judge knows while its pages run. */
type Judge = {
  /** Actions already refused once, so that a failure can be limited to the first request. */
  readonly refusedOnce: Set<string>;
  readonly contests: readonly { readonly id: number; readonly name: string }[];
  readonly options: JudgeOptions;
};

/** The status the scenario refuses this request with, when it is one of those. */
const refusalStatus = (
  action: null | string,
  { options, refusedOnce }: Judge,
): number | undefined => {
  if (action === "enter-contest-json") {
    return options.enterFailure;
  }
  // The catalog fails on its first read only; the next one has to succeed.
  const isFirstCatalogRead = action === "user-contests-json" && !refusedOnce.has(action);
  return isFirstCatalogRead ? options.firstCatalogFailure : undefined;
};

const judgeReplies = (id: number, contests: Judge["contests"], runRows: readonly RunRow[]) => ({
  "user-contests-json": { contests },
  "login-json": { ...IDENTITY, ...USER },
  "enter-contest-json": {
    contest_id: id,
    SID: "cccccccccccccccc",
    EJSID: "dddddddddddddddd",
    ...USER,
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
});

const fulfillJudge = async (route: Route, judge: Judge): Promise<void> => {
  const request = route.request();
  const form = new URLSearchParams(request.postData() ?? "");
  const action = form.get("action") ?? new URL(request.url()).searchParams.get("action");
  const { options } = judge;
  if (action === "user-contests-json") {
    await options.restore;
  } else if (action === "list-runs-json") {
    await options.runs;
  }
  const refusal = refusalStatus(action, judge);
  if (refusal !== undefined) {
    judge.refusedOnce.add(action ?? "");
    await route.fulfill({ status: refusal, body: PRIVATE_REPLY });
    return;
  }
  const id = Number(form.get("contest_id") ?? 77);
  const replies = judgeReplies(id, judge.contests, options.runRows ?? []);
  await fulfillReply(route, Object.entries(replies).find(([name]) => name === action)?.[1]);
};

/** Answers a known action with its reply, and anything else with the page a judge shows outside its API. */
const fulfillReply = async (route: Route, reply: object | undefined): Promise<void> => {
  await route.fulfill(
    reply === undefined
      ? {
          contentType: "text/html",
          body: '<div class="main_phrase">Test Account [Fixture contest]: Contest status</div>',
        }
      : { json: { ok: true, result: reply } },
  );
};

/** The judge as the scenarios need it, behind a saved account. Every request goes to a route here. */
const mockContestResponses = async (page: Page, options: JudgeOptions = {}): Promise<void> => {
  await page.addInitScript(
    ({ identity, stand, user }) => {
      const instance = [location.origin, `/ejudge/${stand}/cgi-bin/new-client`];
      sessionStorage.setItem(
        `bj:mock:account:${JSON.stringify(instance)}`,
        JSON.stringify({ user, pair: identity }),
      );
    },
    {
      identity: IDENTITY,
      stand: FIXTURE_TARGET,
      user: { id: "1", login: USER.user_login, displayName: USER.user_name },
    },
  );
  const judge: Judge = {
    contests: [77, 102, 103, 104].map((id) => ({ id, name: `Fixture contest ${id}` })),
    options,
    refusedOnce: new Set<string>(),
  };
  await page.route("**/cgi-bin/**", async (route) => {
    await fulfillJudge(route, judge);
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
  browserName,
  context,
  page,
}) => {
  let copied = "";
  if (browserName === "chromium") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  } else {
    // WebKit and Firefox require a user gesture for reads. Observe successful native writes.
    await page.exposeFunction("recordCopy", (text: string) => {
      copied = text;
    });
    await page.addInitScript(() => {
      const { clipboard } = globalThis.navigator;
      const write = clipboard.writeText.bind(clipboard);
      clipboard.writeText = async (text) => {
        await write(text);
        await (
          globalThis as typeof globalThis & { recordCopy: (value: string) => Promise<void> }
        ).recordCopy(text);
      };
    });
  }
  await mockContestResponses(page, { firstCatalogFailure: 503 });
  const path = `/contests/77/runs?provider=ejudge&target=${FIXTURE_TARGET}`;
  await page.goto(path);
  await expect(
    page.getByRole("heading", { name: "Не удалось восстановить вход в eJudge" }),
  ).toBeVisible();
  const diagnostic = page.locator("code").filter({ hasText: /HTTP 503/u });
  await expect(diagnostic).not.toContainText("Не удалось восстановить вход в eJudge");
  await expect(diagnostic).toContainText("user-contests-json");
  await expect(diagnostic).not.toContainText(PRIVATE_REPLY);
  await page.getByRole("button", { name: "Скопировать ошибку" }).click();
  await expect
    .poll(async () =>
      browserName === "chromium"
        ? await page.evaluate(async () => await globalThis.navigator.clipboard.readText())
        : copied,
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

test("a contest that cannot be opened offers the way out as a button before the main retry", async ({
  page,
}) => {
  await mockContestResponses(page, { enterFailure: 403 });
  const query = new URLSearchParams({
    provider: "ejudge",
    target: FIXTURE_TARGET,
    next: `/contests/77/problem/1?provider=ejudge&target=${FIXTURE_TARGET}`,
  });
  await page.goto(`/login?${query}`);
  await expect(page.getByRole("heading", { name: "Не удалось открыть контест №77" })).toBeVisible();
  const line = page.getByRole("alert").locator("code");
  await expect(line).toHaveText(
    `HTTP 403 on ${new URL(page.url()).origin}/ejudge/${FIXTURE_TARGET}/cgi-bin/new-register by enter-contest-json`,
  );
  await expect(line).not.toContainText(PRIVATE_REPLY);

  await page.setViewportSize({ width: 320, height: 844 });
  const out = page.getByRole("link", { name: "Все контесты", exact: true });
  const retry = page.getByRole("button", { name: "Повторить", exact: true });
  const look = await out.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      height: element.getBoundingClientRect().height,
      borderStyle: `${style.borderTopStyle} ${style.borderTopWidth}`,
      decoration: style.textDecorationLine,
    };
  });
  const [outBox, retryBox] = await Promise.all([out.boundingBox(), retry.boundingBox()]);
  if (outBox === null || retryBox === null) {
    throw new Error("Both ways forward must be visible on a narrow screen");
  }
  // The way out is drawn as a bordered button as tall as the main one, without a link's underline.
  expect(look.borderStyle).not.toBe("none 0px");
  expect(look.decoration).toBe("none");
  expect(look.height).toBeCloseTo(retryBox.height, 0);
  expect(outBox.height).toBeCloseTo(retryBox.height, 0);
  // It comes first in the row, and the row fits the screen.
  expect(outBox.x).toBeGreaterThanOrEqual(0);
  expect(outBox.x + outBox.width).toBeLessThanOrEqual(retryBox.x);
  expect(retryBox.x + retryBox.width).toBeLessThanOrEqual(320);

  await out.click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe("/");
});

for (const [width, row, plate] of [
  [320, 44, 32],
  [390, 44, 32],
  [1440, 40, 40],
] as const) {
  test(`section tabs are a ${row}px row with a ${plate}px plate at ${width}px`, async ({
    page,
  }) => {
    await mockContestResponses(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/contests/77/problem/1?provider=ejudge&target=${FIXTURE_TARGET}`);
    const nav = page.getByRole("navigation", { name: "Разделы контеста" });
    await expect(nav.locator('[aria-current="page"]')).toHaveText("Задачи");
    await expect
      .poll(async () => {
        return await nav.evaluate((element) => {
          const active = element.querySelector('[aria-current="page"]');
          const pill = element.querySelector(".bj-nav-pill");
          if (active === null || pill === null) {
            return null;
          }
          const link = active.getBoundingClientRect();
          const under = pill.getBoundingClientRect();
          return {
            opacity: getComputedStyle(pill).opacity,
            linkHeight: link.height,
            plateHeight: under.height,
            isCentered: Math.abs(link.top + link.height / 2 - (under.top + under.height / 2)) < 0.5,
            isUnderLabel: under.left <= link.left && under.right >= link.right - 0.5,
          };
        });
      })
      .toEqual({
        opacity: "1",
        linkHeight: row,
        plateHeight: plate,
        isCentered: true,
        isUnderLabel: true,
      });
  });
}

type Control = {
  readonly name: string;
  readonly left: number;
  readonly right: number;
  readonly height: number;
};

/** From the left edge of a 320px screen to its right edge, without one control covering another. */
const isWithinPhone = (controls: readonly Control[]): boolean =>
  controls.every(
    (control, index) =>
      control.left >= 0 &&
      control.right <= 320 &&
      (index === 0 || (controls[index - 1]?.right ?? 0) <= control.left),
  );

test("pagination of eight pages fits a 320px screen and keeps the wide bar on desktop", async ({
  page,
}) => {
  const total = 150;
  await mockContestResponses(page, {
    runRows: Array.from({ length: total }, (_, index) => ({
      run_id: total - index,
      prob_id: 1,
      status: 0,
      run_time: 1,
    })),
  });
  await page.goto(`/contests/77/runs?provider=ejudge&target=${FIXTURE_TARGET}`);
  const bar = page.getByRole("navigation", { name: "Страницы" });
  await expect(bar).toHaveText(/1–20 из 150/u);
  /** The bar as it stands at a width: the buttons that take space, the ellipses, the page's own width. */
  const measure = async (width: number) => {
    await page.setViewportSize({ width, height: 900 });
    // The layout follows the viewport after its resize events.
    await expect
      .poll(async () => await bar.evaluate((nav) => nav.ownerDocument.defaultView?.innerWidth))
      .toBe(width);
    const controls: Control[] = [];
    const buttons = await bar.getByRole("button").all();
    for (const button of buttons) {
      const box = await button.boundingBox();
      // A button that takes no space, such as a number shown on wide screens only, has no box.
      if (box === null) {
        continue;
      }
      const label = await button.getAttribute("aria-label");
      controls.push({
        name: label ?? (await button.textContent())?.trim() ?? "",
        left: box.x,
        right: box.x + box.width,
        height: box.height,
      });
    }
    const gaps = await bar.locator("span[aria-hidden]").filter({ visible: true }).count();
    return {
      controls,
      gaps,
      pageWidth: await bar.evaluate((nav) => nav.ownerDocument.documentElement.scrollWidth),
    };
  };

  const phone = await measure(320);
  // The current page with its neighbour, then the last page behind an ellipsis.
  expect(phone.controls.map((control) => control.name)).toEqual([
    "Предыдущая страница",
    "1",
    "2",
    "8",
    "Следующая страница",
  ]);
  expect(phone.gaps).toBe(1);
  expect(phone.controls.every((control) => control.height >= 44)).toBe(true);
  expect(isWithinPhone(phone.controls)).toBe(true);
  expect(phone.pageWidth).toBeLessThanOrEqual(320);

  // Every page button moves the window by one page.
  await bar.getByRole("button", { name: "8", exact: true }).click();
  await expect(bar).toHaveText(/141–150 из 150/u);
  const last = await measure(320);
  expect(last.controls.map((control) => control.name)).toEqual([
    "Предыдущая страница",
    "1",
    "7",
    "8",
    "Следующая страница",
  ]);
  expect(isWithinPhone(last.controls)).toBe(true);

  // The wide bar keeps the pages at both ends that it showed before.
  const wide = await measure(1440);
  expect(wide.controls.map((control) => control.name)).toEqual([
    "Предыдущая страница",
    "1",
    "5",
    "6",
    "7",
    "8",
    "Следующая страница",
  ]);
  expect(wide.gaps).toBe(1);
  expect(wide.controls.every((control) => control.height === 40)).toBe(true);
});
