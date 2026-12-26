import assert from "node:assert/strict";
import { chromium, firefox, type Page, webkit } from "playwright";

import { executed } from "./verdict.ts";

export type Session = { page: Page; run: Window["judge"]["run"] };

// Reloading a page can keep the same WebKit process alive across unrelated Wasm
// workloads. Give each suite its own process while retaining warm runs inside it.
export async function runSuite(
  { engine, origin }: { engine: string | undefined; origin: string },
  name: string,
  check: (session: Session) => Promise<void>,
): Promise<void> {
  assert.ok(engine === "chromium" || engine === "webkit" || engine === "firefox");
  const browser = await { chromium, firefox, webkit }[engine].launch(
    engine === "chromium" ? { channel: "chromium" } : {},
  );
  try {
    const page = await browser.newPage();
    process.stdout.write(`${engine} ${browser.version()} — ${name}\n`);
    page.on("pageerror", (error) => process.stderr.write(`${error.message}\n`));
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        process.stderr.write(`${msg.text()}\n`);
      }
    });
    await page.goto(origin);
    await page.waitForFunction(() => Boolean(globalThis.window.judge));
    const run: Session["run"] = async (job) => {
      try {
        return await page.evaluate(async (data) => await globalThis.window.judge.run(data), job);
      } catch (error) {
        const phase = await page.evaluate(() => globalThis.window.judge.timing.phase);
        const memory = job.limits?.memoryBytes ?? "default";
        throw new Error(
          `${name}: ${phase} ${job.family} ${job.tests[0]?.id ?? "no tests"} (memory: ${String(memory)})`,
          { cause: error },
        );
      }
    };
    await check({ page, run });
    await page.evaluate(() => {
      globalThis.window.judge.dispose();
    });
    assert.equal(await page.locator("iframe").count(), 0);
  } finally {
    await browser.close();
  }
}

export async function checkIsolation(
  page: Page,
  origin: string,
  run: Window["judge"]["run"],
): Promise<void> {
  await page.evaluate(() => {
    globalThis.localStorage.setItem("probe", "host");
  });
  const source = `from js import globalThis
def inspect():
    print(globalThis.origin)
    for name in ("localStorage","indexedDB"):
        try:
            storage = getattr(globalThis, name)
            if name == "indexedDB":
                storage.open("probe")
            else:
                storage.getItem("probe")
            print("accessible")
        except Exception:
            print("denied")
    # A synchronous worker request exercises connect-src without relying
    # on Pyodide converting a rejected JavaScript promise to an exception.
    request = globalThis.XMLHttpRequest.new()
    request.open("GET", "${origin}/probe", False)
    try:
        request.send()
        print("accessible")
    except Exception:
        print("denied")
inspect()`;
  const [test] = await executed(run, {
    family: "python",
    source,
    tests: [{ id: "opaque", input: "", expected: "null denied denied denied" }],
  });
  assert.equal(test?.verdict, "OK", JSON.stringify(test));
}
