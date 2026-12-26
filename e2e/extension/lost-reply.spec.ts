import { expect } from "@playwright/test";

import { full, problemA, signIn } from "../live/participant";
import { clickBanner, openedApp, test, uploadSolution } from "./browser";
import { listRunIds, startLossyJudge } from "./lossy-judge";

test("a submission with a lost reply arrives once and shows its verdict", async ({
  context,
  background: _ready,
  judge,
}) => {
  const proxy = await startLossyJudge(judge, { hasInterimReply: true, lost: "every reply" });
  try {
    const before = await listRunIds(judge);
    const page = await context.newPage();
    await page.goto(`${proxy.origin}/cgi-bin/new-client?contest_id=${full.id}`);
    await clickBanner(page);
    const app = await openedApp(page);
    await signIn(app);
    const { name, shortName } = problemA(full);
    await app.getByRole("button", { name: `${shortName} ${name}` }).click();
    const marker = await uploadSolution(app);
    await app.getByRole("button", { name: "Отправить", exact: true }).click();
    const run = app.getByRole("tabpanel", { name: /Посылки/u });
    await expect(run).toContainText(marker);
    await expect(run.locator(".bj-vtext-head").first()).toHaveAttribute("data-v", "OK", {
      timeout: 45_000,
    });
    expect(proxy.copies()).toBe(1);
    expect(await listRunIds(judge)).toHaveLength(before.length + 1);
  } finally {
    proxy.close();
  }
});
