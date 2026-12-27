import { expect } from "@playwright/test";

import { alice } from "../ejudge/stand-manifest";
import { full } from "../live/participant";
import { clickBanner, openedApp, picture, test } from "./browser";
import { openPopup } from "./popup";

test("the popup opens the contest of the active tab", async ({ background, context, judge }) => {
  const page = await context.newPage();
  await page.goto(`${judge}/cgi-bin/new-client?contest_id=${full.id}`);
  const popup = await openPopup(context, background, page);
  await expect.poll(popup.text).toContain(`Контест ${full.id} на ${new URL(judge).host}`);
  expect(await popup.text()).toContain(full.name);
  await popup.picture("popup");
  await popup.click();
  const app = await openedApp(page);
  await expect(app.getByText(`Вход на ${new URL(judge).host}`)).toBeVisible();
  expect(context.pages().includes(page)).toBe(true);

  // The same place brings the original page back.
  const other = await openPopup(context, background, page);
  await expect.poll(other.text).toContain("Вернуться на сайт");
  expect(await other.text()).toContain(full.name);
  await other.click();
  await expect(page.locator("better-judge-banner")).toBeVisible();
});

test("the popup asks for an address on other pages", async ({ background, context, judge }) => {
  const page = await context.newPage();
  await page.goto(`${judge}/`);
  await expect(page.locator("better-judge-banner")).toHaveCount(0);
  const popup = await openPopup(context, background, page);
  await expect.poll(popup.text).toContain("Страница не похожа на eJudge");
  await popup.picture("popup-unknown");
});

test("the popup leads from a jury page to the participant page", async ({
  background,
  context,
  judge,
}) => {
  const page = await context.newPage();
  await page.goto(`${judge}/cgi-bin/new-master?contest_id=${full.id}`);
  const popup = await openPopup(context, background, page);
  await expect.poll(popup.text).toContain("Это страница жюри");
  const opened = context.waitForEvent("page");
  await popup.click();
  const participant = await opened;
  await expect(participant.locator("better-judge-banner")).toBeVisible();
  expect(participant.url()).toBe(`${judge}/cgi-bin/new-client?contest_id=${full.id}`);
});

test("a closed banner stays closed in its tab only", async ({
  background: _ready,
  context,
  judge,
}) => {
  const address = `${judge}/cgi-bin/new-client?contest_id=${full.id}`;
  const page = await context.newPage();
  await page.goto(address);
  const banner = page.locator("better-judge-banner");
  const box = await banner.boundingBox();
  if (box === null) {
    throw new Error("Missing banner");
  }
  await page.mouse.click(box.x + box.width - 22, box.y + box.height / 2);
  await expect(banner).toHaveCount(0);
  await page.reload();
  const other = await context.newPage();
  await other.goto(address);
  await expect(other.locator("better-judge-banner")).toBeVisible();
  await expect(banner).toHaveCount(0);
});

test("the settings switch the banner off and on in open tabs", async ({
  background,
  context,
  judge,
}) => {
  const page = await context.newPage();
  await page.goto(`${judge}/cgi-bin/new-client?contest_id=${full.id}`);
  const banner = page.locator("better-judge-banner");
  await expect(banner).toBeVisible();
  const popup = await openPopup(context, background, page);
  await expect.poll(popup.text).toContain(full.name);
  const opened = context.waitForEvent("page");
  await popup.settings();
  const settings = await opened;
  await expect(settings).toHaveURL(/\/options\.html$/u);
  const toggle = settings.getByRole("checkbox", { name: "Показывать баннер на http://127.0.0.1" });
  // The box follows the storage, so its state changes a moment after the click.
  await toggle.click();
  await expect(banner).toHaveCount(0);
  await page.reload();
  await toggle.click();
  await expect(banner).toBeVisible();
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
  const title = await page.title();
  await clickBanner(page);
  const app = await openedApp(page);
  await expect(app.getByText(`Вход на ${new URL(judge).host}`)).toBeVisible();
  await expect.poll(() => new URL(page.url()).search === "").toBe(true);
  const address = new URL(app.url());
  expect([...address.searchParams.keys()]).toEqual(["server", "contest"]);
  expect(address.searchParams.get("contest")).toBe(full.id);
  // The page of the signed-in user waits under the app and comes back as it was.
  await expect(page).toHaveTitle(/Better Judge/u);
  await app.getByRole("link", { name: "Вернуться на сайт" }).click();
  await expect(page.locator("better-judge-banner")).toBeVisible();
  await expect(page).toHaveTitle(title);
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
