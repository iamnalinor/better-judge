import { expect } from "@playwright/test";

import { alice } from "../ejudge/stand-manifest";
import {
  action,
  closed,
  enter,
  expire,
  full,
  link,
  minimal,
  observer,
  signIn,
  test,
  workspace,
} from "./participant";

test("rejects a wrong password, restores an accepted login and forgets it on sign-out", async ({
  page,
}) => {
  await page.goto(workspace(full));
  await signIn(page, alice, crypto.randomUUID());
  await expect(page.getByText("Сервер отказал во входе")).toBeVisible();
  await signIn(page);
  const logout = page.getByRole("button", { name: `Выйти (${alice.login})` });
  await expect(logout).toBeVisible();
  let freshLogins = 0;
  page.on("request", (req) => {
    if (action(req) === "login-json") {
      freshLogins++;
    }
  });
  await page.reload();
  await logout.click();
  expect(freshLogins).toBe(0);
  const field = page.locator("input[type=password]");
  await expect(field).toBeVisible();
  await page.goto(workspace(full));
  await expect
    .poll(
      async () =>
        await field.evaluate((input) => input instanceof HTMLInputElement && input.value === ""),
    )
    .toBe(true);
  await expect(page.getByRole("button", { name: "Войти" })).toBeDisabled();
});

test("starts at sign-in and shows real progress from separate contest sessions", async ({
  page,
  traffic,
}) => {
  const credentialRequests: string[] = [];
  page.on("request", (req) => {
    if (action(req) === "login-json") {
      credentialRequests.push(new URL(req.url()).pathname);
    }
  });
  await page.goto(link("/"));
  await expect(page.getByRole("button", { name: "Войти", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Контесты" })).toHaveCount(0);
  // A positive control on a static asset checks the audit independently of eJudge.
  const marker = crypto.randomUUID();
  await page.context().addCookies([
    {
      name: "bj-probe",
      value: marker,
      domain: new URL(page.url()).hostname,
      path: "/favicon.svg",
      sameSite: "Strict",
    },
  ]);
  await page.evaluate(async (value) => {
    await globalThis.fetch("/favicon.svg", { cache: "no-store", headers: { "X-BJ-Probe": value } });
  }, marker);
  await expect
    .poll(() =>
      traffic.headers.some((headers) => {
        const lower = headers.toLowerCase();
        return lower.includes(`bj-probe=${marker}`) && lower.includes(`"x-bj-probe":"${marker}"`);
      }),
    )
    .toBe(true);
  await signIn(page);
  await expect(page.getByRole("heading", { name: "Контесты" })).toBeVisible();
  await expect(page.getByRole("link", { name: full.name, exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: minimal.name, exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Задача A\./u })).toHaveCount(2);
  const hasDistinctSessions = await page.evaluate(() => {
    const pairs = Object.entries(globalThis.sessionStorage)
      .filter(([key]) => key.startsWith("bj:mock:account:") || key.startsWith("bj:mock:session:"))
      .map(([, value]) => {
        const data: unknown = typeof value === "string" ? JSON.parse(value) : null;
        return typeof data === "object" &&
          data !== null &&
          "pair" in data &&
          typeof data.pair === "object" &&
          data.pair !== null &&
          "SID" in data.pair &&
          typeof data.pair.SID === "string"
          ? data.pair.SID
          : null;
      });
    return pairs.length === 3 && !pairs.includes(null) && new Set(pairs).size === 3;
  });
  expect(hasDistinctSessions).toBe(true);
  expect(credentialRequests).toEqual([expect.stringMatching(/\/new-register$/u)]);
  await page.reload();
  await expect(page.getByRole("link", { name: /^Задача A\./u })).toHaveCount(2);
  expect(credentialRequests).toHaveLength(1);
  await page.getByRole("link", { name: minimal.name, exact: true }).click();
  await expect(page.getByRole("link", { name: `${minimal.id} ${minimal.name}` })).toBeVisible();
  const logoutPaths: string[] = [];
  page.on("response", (response) => {
    if (action(response.request()) === "logout" && response.ok()) {
      logoutPaths.push(new URL(response.url()).pathname.split("/").at(-1) ?? "");
    }
  });
  await page.getByRole("button", { name: `Выйти (${alice.login})` }).click();
  await expect(page.getByRole("button", { name: "Войти", exact: true })).toBeVisible();
  await expect
    .poll(() => logoutPaths.toSorted((a, b) => a.localeCompare(b)))
    .toEqual(["new-client", "new-client", "new-register"]);
});

test("shows the scheduled contest before it starts", async ({ page }) => {
  await page.goto(link(`/contests/${closed.id}/problem`));
  await signIn(page, observer);
  await expect(page.getByText("Контест не начался")).toBeVisible();
});

test("renews an expired contest session without asking for the account password", async ({
  page,
}) => {
  await enter(page);
  await expire(page);
  const next = full.problems[1];
  if (next === undefined) {
    throw new Error("Missing second problem");
  }
  await page.getByRole("button", { name: `${next.shortName} ${next.name}` }).click();
  await expect(page.getByRole("heading", { name: next.name, exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("shows the full submission number at desktop and mobile widths", async ({ page }) => {
  const id = 2_147_483_647;
  await page.route("**/cgi-bin/new-client", async (route) => {
    if (action(route.request()) !== "list-runs-json") {
      await route.continue();
      return;
    }
    await route.fulfill({
      json: {
        ok: true,
        result: {
          runs: [{ run_id: id, prob_id: Number(full.problems[0]?.id), status: 0, run_time: 1 }],
        },
      },
    });
  });
  await page.goto(link(`/contests/${full.id}/runs`));
  await signIn(page);
  const number = page.getByText(String(id), { exact: true });
  await expect(number).toBeVisible();
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await number.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const cell = element.getBoundingClientRect();
        return (
          [...range.getClientRects()].every((rect) => rect.right <= cell.right + 1) &&
          getComputedStyle(element).textOverflow !== "ellipsis"
        );
      }),
    ).toBe(true);
  }
});
