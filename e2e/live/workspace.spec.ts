import { expect, type Page, type Response } from "@playwright/test";
import { createHash } from "node:crypto";

import { alice, capabilities, type Contest, type Problem } from "../ejudge/stand-manifest";
import { action, enter, expire, full, minimal, problemA, standTag, test } from "./participant";

async function openStatement(page: Page, problem: Problem) {
  await page.getByRole("button", { name: `${problem.shortName} ${problem.name}` }).click();
  const isMarkdown = problem.attachment !== undefined && capabilities(full, standTag()).markdown;
  await expect(
    page
      .getByRole("article")
      .getByRole("heading", { name: problem.name, exact: true, level: isMarkdown ? 1 : 3 }),
  ).toBeVisible();
}

test("renders every seeded statement and loads the diagram through the participant session", async ({
  page,
}) => {
  const files: string[] = [];
  page.on("request", (req) => {
    if (action(req) === "get-file") {
      files.push(new URLSearchParams(req.postData() ?? "").get("file") ?? "");
    }
  });
  await enter(page);
  for (const problem of full.problems) {
    await openStatement(page, problem);
    if (problem.attachment === undefined) {
      continue;
    }
    const image = page.getByRole("article").locator("img");
    await expect(image).toHaveAttribute("src", /^blob:/u);
    await expect
      .poll(
        async () =>
          await image.evaluate((node) => node instanceof HTMLImageElement && node.naturalWidth > 0),
      )
      .toBe(true);
    expect(files).toContain(problem.attachment.name);
  }
});

const sum =
  '#include <stdio.h>\nint main(void){int a,b;scanf("%d%d",&a,&b);printf("%d\\n",a+b);return 0;}';
const loop = "int main(void){for(;;){}}";
const compileError = "#error deliberate_failure";

async function upload(page: Page, source: string) {
  const marker = crypto.randomUUID().slice(0, 8);
  await expect(page.locator(".monaco-editor .view-lines").first()).toBeVisible();
  await page.getByLabel("Загрузить файл").setInputFiles({
    name: "solution.c",
    mimeType: "text/plain",
    buffer: Buffer.from(`// ${marker}\n${source}\n`),
  });
  await expect(page.locator(".monaco-editor .view-lines").first()).toContainText(marker);
}

async function checkBootstrap(page: Page, response: Response | undefined) {
  if (response === undefined) {
    throw new Error("Missing browser runner bootstrap");
  }
  expect(response.status()).toBe(200);
  expect(response.request().redirectedFrom()).toBeNull();
  expect(response.request().resourceType()).toBe("fetch");
  const html = await response.text();
  const [head, block] = html.split("<script>", 2);
  const script = block?.split("</script>", 1)[0];
  if (script === undefined) {
    throw new Error("Missing bootstrap script");
  }
  const hash = createHash("sha256").update(script).digest("base64");
  expect(head).toContain(`script-src 'sha256-${hash}' 'wasm-unsafe-eval'`);
  expect(head).toContain("worker-src blob:");
  expect(head).toContain("connect-src 'none'");
  await expect(page.locator('iframe[sandbox="allow-scripts"][srcdoc]')).toHaveAttribute(
    "srcdoc",
    html,
  );
}

test("runs A+B in the browser and terminates an infinite loop", async ({ page }) => {
  test.setTimeout(180_000);
  const bootstraps: Response[] = [];
  page.on("response", (response) => {
    if (new URL(response.url()).pathname === "/bj/runner/sandbox.html") {
      bootstraps.push(response);
    }
  });
  await enter(page);
  const output = page.getByRole("tabpanel", { name: "Вывод запуска" });
  const run = page.getByRole("button", { name: "Запустить", exact: true });
  await upload(page, sum);
  await run.click();
  await expect.poll(async () => await output.innerText(), { timeout: 100_000 }).toContain("OK");
  await checkBootstrap(page, bootstraps[0]);
  await upload(page, loop);
  await run.click();
  await expect.poll(async () => await output.innerText(), { timeout: 60_000 }).toContain("TL");
  await expect(output).toContainText("<пусто>");
  await expect(output).not.toContainText("Превышен лимит времени");
  await expect(output.getByRole("region", { name: "Ошибка" })).toHaveCount(0);
});

const submit = (page: Page) => page.getByRole("button", { name: "Отправить", exact: true });
const details = (page: Page) => page.getByRole("tabpanel", { name: /Посылки/u });

async function verdict(page: Page, kind: string) {
  const panel = details(page);
  await expect
    .poll(
      async () =>
        await panel
          .locator(".bj-vtext-head")
          .evaluateAll((nodes) =>
            nodes[0] instanceof HTMLElement ? nodes[0].dataset["v"] : undefined,
          ),
      { timeout: 45_000 },
    )
    .toBe(kind);
  await expect(panel.getByRole("link", { name: "Страница посылки" })).toBeVisible();
}

async function checkProtocol(page: Page, contest: Contest) {
  const panel = details(page);
  const heading = panel.getByRole("heading", { name: "Протокол тестирования" });
  const depth = capabilities(contest, standTag()).protocolDepth;
  if (depth === "verdict") {
    await expect(heading).toHaveCount(0);
    return;
  }
  await expect(heading).toBeVisible();
  if (depth !== "testData") {
    return;
  }
  const rows = panel.getByRole("button", { name: /^\d+ OK/u });
  await expect(rows).toHaveCount(problemA(contest).testCount);
  await panel.getByRole("link", { name: "Страница посылки" }).click();
  const report = page.getByRole("main");
  await report.getByRole("button", { name: /^1 OK/u }).click();
  // Metadata-only streams are loaded on demand from the full report.
  const expand = report.getByText("Показать полный вывод");
  if (await expand.isVisible()) {
    await expand.click();
  }
  for (const label of ["Ввод", "Ожидается", "Получено"]) {
    await expect(report.getByText(label, { exact: true })).toBeVisible();
  }
}

for (const contest of [full, minimal]) {
  test(`${contest.name} shows the allowed report and standings after a single double-clicked submission`, async ({
    page,
  }) => {
    await enter(page, contest);
    await upload(page, sum);
    const origin = await page.evaluate(() => globalThis.performance.timeOrigin);
    let writes = 0;
    page.on("request", (req) => {
      if (action(req) === "submit-run") {
        writes++;
      }
    });
    await submit(page).dblclick();
    await verdict(page, "OK");
    expect(await page.evaluate(() => globalThis.performance.timeOrigin)).toBe(origin);
    await checkProtocol(page, contest);
    const standings = page.getByRole("link", { name: "Результаты" });
    if (capabilities(contest, standTag()).standings) {
      await standings.click();
      await expect(page.getByRole("main")).toContainText(alice.login);
    } else {
      await expect(standings).toHaveCount(0);
    }
    expect(writes).toBe(1);
  });
}

test("includes the compiler diagnostic in the rejected solution", async ({ page }) => {
  await enter(page);
  await upload(page, compileError);
  await submit(page).click();
  await verdict(page, "CE");
  await expect(details(page).getByLabel("Вывод компилятора")).toContainText("deliberate_failure");
});

test("does not replay an expired submission and shows WA after an explicit resubmit", async ({
  page,
}) => {
  await enter(page);
  await upload(page, '#include <stdio.h>\nint main(void){puts("234567");return 0;}');
  await expire(page);
  let writes = 0;
  page.on("request", (req) => {
    if (action(req) === "submit-run") {
      writes++;
    }
  });
  await submit(page).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Решение не отправлено")).toBeVisible();
  expect(writes).toBe(1);
  await submit(page).click();
  await verdict(page, "WA");
  expect(writes).toBe(2);
});
