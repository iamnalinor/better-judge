import { expect } from "@playwright/test";

import { alice } from "../ejudge/stand-manifest";
import { full } from "../live/participant";
import { clickBanner, picture, test } from "./browser";
import { openPopup } from "./popup";

test("the popup opens the contest of the active tab", async ({ background, context, judge }) => {
  const page = await context.newPage();
  await page.goto(`${judge}/cgi-bin/new-client?contest_id=${full.id}`);
  const popup = await openPopup(context, background, page);
  await expect.poll(popup.text).toContain(`Контест ${full.id}`);
  await popup.picture("popup");
  const opened = context.waitForEvent("page");
  await popup.click();
  const app = await opened;
  await expect(app.getByText(`Вход на ${new URL(judge).host}`)).toBeVisible();
});

test("the popup offers contest.solutions on other pages", async ({
  background,
  context,
  judge,
}) => {
  const page = await context.newPage();
  await page.goto(`${judge}/`);
  await expect(page.locator("better-judge-banner")).toHaveCount(0);
  const popup = await openPopup(context, background, page);
  await expect.poll(popup.text).toContain("Контест не найден");
  await popup.picture("popup-no-contest");
  const opened = context.waitForEvent("page");
  await popup.click();
  const app = await opened;
  await expect(app).toHaveURL(
    (url) =>
      url.pathname === "/app.html" &&
      url.searchParams.get("server") === "https://contest.solutions/cgi-bin/new-client" &&
      !url.searchParams.has("contest"),
  );
});

test("the banner keeps the contest number after sign-in on the judge", async ({
  background: _ready,
  context,
  judge,
}) => {
  const page = await context.newPage();
  await page.goto(`${judge}/cgi-bin/new-client?contest_id=${full.id}`);
  // Filled in the page: Playwright embeds fill() values in the titles of report steps.
  await page.locator("form", { has: page.locator('input[type="password"]') }).evaluate(
    (form, values) => {
      for (const [name, value] of values) {
        const field = form.querySelector(`input[name="${CSS.escape(name)}"]`);
        if (field instanceof HTMLInputElement) {
          field.value = value;
        }
      }
    },
    [
      ["login", alice.login],
      ["password", alice.password],
    ] as const,
  );
  await page.locator('input[name="action_2"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await expect(page.locator("better-judge-banner")).toBeVisible();
  const opened = context.waitForEvent("page");
  await clickBanner(page);
  const app = await opened;
  await expect(app.getByText(`Вход на ${new URL(judge).host}`)).toBeVisible();
  const address = new URL(app.url());
  expect([...address.searchParams.keys()]).toEqual(["server", "contest"]);
  expect(address.searchParams.get("contest")).toBe(full.id);
});

test("app.html refuses a wrong address and never requests access from an unverified link", async ({
  context,
  extensionUrl,
}) => {
  const page = await context.newPage();
  await page.goto(`${extensionUrl}app.html?server=javascript:alert(1)`);
  await expect(page.getByRole("heading", { name: "Неверный адрес сервера" })).toBeVisible();
  const server = encodeURIComponent("https://judge.example/cgi-bin/new-client");
  await page.goto(`${extensionUrl}app.html?server=${server}`);
  await expect(page.getByRole("heading", { name: "Нет доступа к judge.example" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Разрешить/u })).toHaveCount(0);
  await picture(page, "access");
});

test("plain HTTP returns to the contest without forwarding a session", async ({
  context,
  extensionUrl,
}) => {
  const page = await context.newPage();
  const server = "http://judge.test/cgi-bin/new-client";
  const requests: string[] = [];
  await page.route("http://judge.test/**", async (route) => {
    requests.push(route.request().url());
    await route.fulfill({ body: "Original page" });
  });
  await page.goto(
    `${extensionUrl}app.html?server=${encodeURIComponent(server)}&contest=7&SID=secret`,
  );
  await expect(page.getByRole("heading", { name: "У judge.test нет HTTPS" })).toBeVisible();
  await expect(page.locator("form, input, button")).toHaveCount(0);
  expect(requests).toEqual([]);
  await page.getByRole("link", { name: "Вернуться обратно" }).click();
  await expect(page).toHaveURL(`${server}?contest_id=7`);
  expect(requests).toEqual([`${server}?contest_id=7`]);
});
