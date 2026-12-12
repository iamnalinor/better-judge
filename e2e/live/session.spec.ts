import { expect } from "@playwright/test";
import { env } from "node:process";

import { alice, manifest } from "../ejudge/stand-manifest";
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

test("honors the anonymous contest selection policy", async ({ page, traffic }) => {
  await page.goto(link("/"));
  if (env["EJ_CONTEST_SELECT"] === "yes") {
    for (const contest of manifest.contests) {
      await expect(page.getByRole("link", { name: contest.name })).toBeVisible();
    }
    await page.getByRole("link", { name: minimal.name }).click();
  } else {
    await expect(page).toHaveURL((url) => url.pathname === "/login");
    await expect(page.getByRole("heading", { name: "Контесты" })).toHaveCount(0);
    await page.goto(`${link("/")}&contest_id=${minimal.id}`);
  }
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
  await expect(page.getByRole("link", { name: `${minimal.id} ${minimal.name}` })).toBeVisible();
});

test("shows the scheduled contest before it starts", async ({ page }) => {
  await page.goto(link(`/contests/${closed.id}/problem`));
  await signIn(page, observer);
  await expect(page.getByText("Контест не начался")).toBeVisible();
});

test("resumes the interrupted read without reloading after upstream logout", async ({ page }) => {
  await enter(page);
  const origin = await page.evaluate(() => globalThis.performance.timeOrigin);
  await expire(page);
  const next = full.problems[1];
  if (next === undefined) {
    throw new Error("Missing second problem");
  }
  await page.getByRole("button", { name: `${next.shortName} ${next.name}` }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  const bob = manifest.users.find((user) => user.login === "bj-bob");
  if (bob === undefined) {
    throw new Error("Missing second participant");
  }
  await signIn(page, bob);
  await expect(page.getByRole("dialog")).toContainText("другого аккаунта");
  await signIn(page);
  await expect(page.getByRole("heading", { name: next.name, exact: true })).toBeVisible();
  expect(await page.evaluate(() => globalThis.performance.timeOrigin)).toBe(origin);
  await page.reload();
  await expect(page.getByRole("heading", { name: next.name, exact: true })).toBeVisible();
});
