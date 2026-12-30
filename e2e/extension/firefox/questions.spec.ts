import { expect } from "@playwright/test";

import { findClars, readAllClars, signInJury } from "../../ejudge/jury";
import { full } from "../../live/participant";
import { startLossyJudge } from "../lossy-judge";
import { clickBanner, enterProblem, expectAlice, openedApp, test } from "./browser";

test("a question with a lost reply arrives once and gets the answer of the jury", async ({
  firefox,
  judge,
}) => {
  const proxy = await startLossyJudge(judge, { hasInterimReply: true, lost: "every reply" });
  try {
    await readAllClars(judge, full);
    await clickBanner(firefox, proxy.origin);
    await openedApp(firefox);
    await enterProblem(firefox);
    await firefox.click('[aria-label="Задать вопрос"]');
    const marker = crypto.randomUUID().slice(0, 8);
    await firefox.type("dialog input", marker);
    await firefox.type("dialog textarea", "Могут ли числа быть отрицательными?");
    await firefox.click("dialog button", "Отправить");
    await expect.poll(firefox.text).toContain("Вопрос отправлен");
    expect(proxy.copies()).toBe(1);
    const [clar = "", ...copies] = await findClars(judge, full, marker);
    expect(copies).toEqual([]);

    const jury = await signInJury(judge, full);
    await jury.answer(clar, "Нет, только натуральные.");
    await expect.poll(firefox.text, { timeout: 30_000 }).toContain("Жюри ответило на вопрос");
    await firefox.click("button", "Жюри ответило на вопрос");
    await expect.poll(firefox.text).toContain("Нет, только натуральные.");
  } finally {
    proxy.close();
  }
});

test.describe("under the strict protection", () => {
  test.use({ isStrict: true });

  test("an unsent question is kept after a reload", async ({ firefox, judge }) => {
    const text = `Могут ли числа быть отрицательными? ${crypto.randomUUID()}`;
    await clickBanner(firefox, judge);
    await openedApp(firefox);
    await enterProblem(firefox);
    await firefox.click('[aria-label="Задать вопрос"]');
    await firefox.type("dialog textarea", text);

    await firefox.leaveFrame();
    await firefox.command("WebDriver:Refresh");
    await openedApp(firefox);
    await expectAlice(firefox);
    await firefox.click('[aria-label="Задать вопрос"]');
    await expect
      .poll(
        async () => await firefox.run("return document.querySelector('dialog textarea')?.value;"),
      )
      .toBe(text);
  });
});
