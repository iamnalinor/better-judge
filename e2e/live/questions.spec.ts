import { expect, type Page } from "@playwright/test";

import { findClars, readAllClars, signInJury } from "../ejudge/jury";
import { action, enter, full, link, minimal, standTag, test } from "./participant";

const TEXT = "Могут ли числа быть отрицательными?\nВ условии про это ничего нет.";
const NEXT_POLL = 30_000;
const IDLE_POLL = 75_000;
const judge = (baseURL: string | undefined) => `${baseURL}/ejudge/${standTag().slice(1)}`;
const newMarker = () => crypto.randomUUID().slice(0, 8);

async function ask(page: Page, subject: string) {
  await page.getByRole("button", { name: "Задать вопрос" }).click();
  const dialog = page.getByRole("dialog", { name: "Вопрос жюри" });
  await dialog.getByLabel("Тема", { exact: true }).fill(subject);
  await dialog.getByLabel("Вопрос", { exact: true }).fill(TEXT);
  await dialog.getByRole("button", { name: "Отправить" }).click();
  return dialog;
}

test("asks a question, then shows the answer and an announcement of the jury", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(150_000);
  const origin = judge(baseURL);
  await readAllClars(origin, full);
  await enter(page);
  const marker = newMarker();
  await expect(await ask(page, marker)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Вопрос отправлен/u })).toBeVisible();
  const section = page.getByRole("navigation").getByRole("link", { name: /^Вопросы/u });
  await expect(section).toBeVisible();

  const [clar = "", ...copies] = await findClars(origin, full, marker);
  expect(copies).toEqual([]);
  const jury = await signInJury(origin, full);
  await jury.answer(clar, "Нет, только натуральные.");
  const answer = page.getByRole("button", { name: /^Жюри ответило на вопрос/u });
  await expect(answer).toContainText(marker, { timeout: NEXT_POLL });
  await expect(section.getByRole("img", { name: "Непрочитанных: 1" })).toBeVisible();
  await answer.click();
  const thread = page.getByRole("article").filter({ hasText: marker });
  await expect(thread).toContainText("Ответ жюри");
  await expect(thread).toContainText("Нет, только натуральные.");
  await expect(thread.getByText(TEXT)).toHaveCount(1);
  await expect(section.getByRole("img")).toHaveCount(0);

  const news = newMarker();
  await jury.announce(news, "Контест продлён на 30 минут.");
  // An announcement already present when the page opens marks the tab, without a toast.
  await page.goBack();
  await page.reload();
  await expect(section.getByRole("img", { name: "Непрочитанных: 1" })).toBeVisible();
  const announcement = page.getByRole("button", { name: /^Объявление жюри/u });
  await expect(announcement).toHaveCount(0);

  // Only a newer announcement published while the page is open produces a toast.
  const fresh = newMarker();
  await jury.announce(fresh, "Примеры обновлены.");
  await expect(announcement).toContainText(fresh, { timeout: IDLE_POLL });
  await expect(announcement).not.toContainText(news);
  await announcement.click();
  await expect(page.getByRole("article").filter({ hasText: news })).toContainText(
    "Контест продлён на 30 минут.",
  );
  await expect(page.getByRole("article").filter({ hasText: fresh })).toContainText(
    "Примеры обновлены.",
  );
});

test("finds a question whose reply was lost and never sends it twice", async ({
  page,
  baseURL,
}) => {
  const origin = judge(baseURL);
  await enter(page);
  let writes = 0;
  await page.route("**/cgi-bin/new-client", async (route) => {
    if (action(route.request()) !== "submit-clar") {
      await route.fallback();
      return;
    }
    writes += 1;
    await route.fetch();
    await route.abort("connectionreset");
  });
  const marker = newMarker();
  await expect(await ask(page, marker)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Вопрос отправлен/u })).toBeVisible();
  expect(writes).toBe(1);
  expect(await findClars(origin, full, marker)).toHaveLength(1);
});

test("keeps the text of a question that did not reach the judge", async ({ page, baseURL }) => {
  const origin = judge(baseURL);
  await enter(page);
  let isBroken = true;
  await page.route("**/cgi-bin/new-client", async (route) => {
    await (isBroken && action(route.request()) === "submit-clar"
      ? route.abort("connectionreset")
      : route.fallback());
  });
  const marker = newMarker();
  const dialog = await ask(page, marker);
  await expect(dialog.getByRole("alert")).toContainText("вопрос не дошёл до жюри");
  isBroken = false;
  await page.reload();
  await page.getByRole("button", { name: "Задать вопрос" }).click();
  await expect(dialog.getByLabel("Вопрос", { exact: true })).toHaveValue(TEXT);
  await dialog.getByRole("button", { name: "Отправить" }).click();
  await expect(dialog).toHaveCount(0);
  expect(await findClars(origin, full, marker)).toHaveLength(1);
});

test("offers no questions where the contest has them disabled", async ({ page }) => {
  await enter(page, minimal);
  await expect(page.getByRole("button", { name: "Отправить", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Задать вопрос" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Вопросы|Объявления/u })).toHaveCount(0);
  await page.goto(link(`/contests/${minimal.id}/questions`));
  await expect(page.getByText("В этом контесте нет вопросов жюри")).toBeVisible();
});
