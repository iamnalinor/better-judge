import { expect } from "@playwright/test";

import { test } from "./browser";

test("manual welcome mode opens the demo and returns to the access choice", async ({
  context,
  extensionUrl,
}) => {
  const page = await context.newPage();
  await page.goto(`${extensionUrl}welcome.html`);
  const offer = page.getByRole("radio", { name: /Предлагать на любом eJudge/u });
  await expect(offer).toBeChecked();
  await page.getByText("Вручную", { exact: true }).click();
  await page.getByRole("button", { name: "Продолжить" }).click();
  await expect(page.getByRole("heading", { name: /значок расширения/u })).toBeFocused();
  await page.getByRole("button", { name: "Значок Better Judge" }).click();
  await page.getByRole("button", { name: "Разрешить и открыть" }).click();
  await expect(page.getByText(/Можно вернуться обратно в любой момент/u)).toBeVisible();
  await page.getByRole("button", { name: "Изменить режим" }).click();
  await expect(page.getByRole("radio", { name: /Вручную/u })).toBeChecked();
});
