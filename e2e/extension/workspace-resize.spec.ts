import { expect } from "@playwright/test";

import { full, signIn } from "../live/participant";
import { test } from "./browser";

test("keeps the paragraph being read and the Monaco caret across layout changes", async ({
  context,
  extensionUrl,
  judge,
}) => {
  const page = await context.newPage();
  const server = encodeURIComponent(`${judge}/cgi-bin/new-client`);
  await page.goto(`${extensionUrl}app.html?server=${server}&contest=${full.id}`);
  await signIn(page);
  const lines = page.locator(".monaco-editor .view-lines").first();
  await expect(lines).toBeVisible();
  const pane = page.locator("[data-bj-reading]");
  // Give the short fixture a long scroll range without changing the judge's statement.
  await pane.evaluate((element) => {
    for (let index = 0; index < 100; index += 1) {
      const paragraph = document.createElement("p");
      paragraph.textContent = `Paragraph ${index}`;
      paragraph.style.flex = "0 0 48px";
      element.append(paragraph);
    }
    const marker = element.querySelectorAll("p");
    const anchor = marker.item(marker.length - 50);
    anchor.scrollIntoView({ block: "start" });
    anchor.tabIndex = -1;
    anchor.focus({ preventScroll: true });
  });
  const marker = page.getByText("Paragraph 50", { exact: true });
  const resize = async (width: number) => {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator("[data-dock]")).toHaveCount(width < 1024 ? 1 : 0);
  };
  for (const width of [390, 1440]) {
    await resize(width);
    await expect(marker).toBeInViewport({ ratio: 0.8 });
  }
  await lines.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText("endMarker");
  await resize(390);
  await page.keyboard.insertText("Mobile");
  await resize(1440);
  await page.keyboard.insertText("Desktop");
  await expect(lines).toContainText("endMarkerMobileDesktop");
});
