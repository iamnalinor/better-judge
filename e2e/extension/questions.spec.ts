import { expect, type Page } from "@playwright/test";

import { findClars, readAllClars, signInJury } from "../ejudge/jury";
import { full, signIn } from "../live/participant";
import { clickBanner, openedApp, picture, test } from "./browser";
import { startLossyJudge } from "./lossy-judge";

const openForm = async (page: Page, shouldSignIn = true) => {
  const app = await openedApp(page);
  if (shouldSignIn) {
    await signIn(app);
  }
  await app.getByRole("button", { name: "Задать вопрос" }).click();
  return app.getByLabel("Вопрос", { exact: true });
};

test("a question with a lost reply arrives once and gets the answer of the jury", async ({
  context,
  background: _ready,
  judge,
}) => {
  const proxy = await startLossyJudge(judge, { hasInterimReply: true, lost: "every reply" });
  try {
    await readAllClars(judge, full);
    const page = await context.newPage();
    await page.goto(`${proxy.origin}/cgi-bin/new-client?contest_id=${full.id}`);
    await clickBanner(page);
    const app = await openedApp(page);
    await signIn(app);
    await app.getByRole("button", { name: "Задать вопрос" }).click();
    const marker = crypto.randomUUID().slice(0, 8);
    await app.getByLabel("Тема", { exact: true }).fill(marker);
    await app.getByLabel("Вопрос", { exact: true }).fill("Могут ли числа быть отрицательными?");
    await picture(page, "question");
    await app.getByRole("dialog").getByRole("button", { name: "Отправить" }).click();
    await expect(app.getByRole("button", { name: /^Вопрос отправлен/u })).toBeVisible();
    expect(proxy.copies()).toBe(1);
    const [clar = "", ...copies] = await findClars(judge, full, marker);
    expect(copies).toEqual([]);

    const jury = await signInJury(judge, full);
    await jury.answer(clar, "Нет, только натуральные.");
    const notice = app.getByRole("button", { name: /^Жюри ответило на вопрос/u });
    await expect(notice).toContainText(marker, { timeout: 30_000 });
    await notice.click();
    await expect(app.getByRole("article").filter({ hasText: marker })).toContainText(
      "Нет, только натуральные.",
    );
    await picture(page, "questions");
  } finally {
    proxy.close();
  }
});

test.describe("with third-party cookies blocked", () => {
  test.use({ blockedCookies: "third-party" });

  test("an unsent question is kept after the tab closes", async ({
    background: _ready,
    context,
    judge,
  }) => {
    const text = `Могут ли числа быть отрицательными? ${crypto.randomUUID()}`;
    const visit = async () => {
      const page = await context.newPage();
      await page.goto(`${judge}/cgi-bin/new-client?contest_id=${full.id}`);
      return page;
    };
    const first = await visit();
    await clickBanner(first);
    const field = await openForm(first);
    await field.fill(text);
    await first.close();
    // After the first sign-in the site opens by itself and restores the saved session.
    await expect(await openForm(await visit(), false)).toHaveValue(text);
  });
});
