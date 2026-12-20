import assert from "node:assert/strict";
import { chromium, type Page, webkit } from "playwright";

import { executed } from "./verdict.ts";

export async function launchBrowser(engine: string | undefined) {
  assert.ok(engine === "chromium" || engine === "webkit");
  const browser =
    engine === "chromium" ? await chromium.launch({ channel: "chromium" }) : await webkit.launch();
  const page = await browser.newPage();
  process.stdout.write(`${engine} ${browser.version()}\n`);
  page.on("pageerror", (error) => process.stderr.write(`${error.message}\n`));
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      process.stderr.write(`${msg.text()}\n`);
    }
  });
  return { browser, page };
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
