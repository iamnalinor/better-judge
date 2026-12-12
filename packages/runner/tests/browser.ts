import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Page } from "playwright";

import type { LanguageFamily, RunReport } from "@better-judge/contract";

import { brokenAssets, manifestRecovery, sandboxPolicy } from "./support/assets.ts";
import { checkCompilerOptions } from "./support/compiler-options.ts";
import { checkCppExceptions } from "./support/cpp-exceptions.ts";
import { checkNativeLimits, checkStackLimits } from "./support/native-limits.ts";
import { checkOutputLimits } from "./support/output-limits.ts";
import { checkPythonTimeout } from "./support/python-timeout.ts";
import { checkCustomFailures, checkPythonShutdown } from "./support/script-exit.ts";

const directory = path.join(import.meta.dirname, "../../../.cache/runner-browser");
const assets = path.join(directory, "assets");
await mkdir(directory, { recursive: true });
execFileSync(process.execPath, [
  path.join(import.meta.dirname, "../bin/copy-assets.ts"),
  "copy-assets",
  assets,
]);
execFileSync(process.execPath, [
  "build",
  fileURLToPath(new URL("support/host.ts", import.meta.url)),
  "--target=browser",
  "--outfile",
  path.join(directory, "host.js"),
]);
const hostPolicy = sandboxPolicy(await readFile(path.join(assets, "sandbox.html"), "utf8"));
const probe = { requests: 0 };
function serve(pathname: string, response: ServerResponse): void {
  if (pathname === "/probe") {
    probe.requests++;
    response.end("host");
    return;
  }
  if (pathname === "/") {
    response.setHeader("Content-Security-Policy", hostPolicy);
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.end('<script src="/host.js" defer></script>');
    return;
  }
  if (!/^\/(?:host\.js|assets\/[\w.+-]+)$/u.test(pathname)) {
    response.writeHead(404).end();
    return;
  }
  void sendFile(pathname, response);
}
async function sendFile(pathname: string, response: ServerResponse): Promise<void> {
  const mime: Record<string, string> = {
    html: "text/html",
    js: "application/javascript; charset=utf-8",
  };
  response.setHeader(
    "Content-Type",
    mime[path.extname(pathname).slice(1)] ?? "application/octet-stream",
  );
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- The route above accepts only fixed filenames or a single asset basename.
    const file = await readFile(path.join(directory, pathname));
    response.end(file);
  } catch {
    response.writeHead(404).end();
  }
}
const server = createServer((request, response) => {
  serve(request.url ?? "", response);
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
assert.ok(address !== null && typeof address === "object");
const origin = `http://127.0.0.1:${address.port}`;
const browser = await chromium.launch({ channel: "chromium" });
const page = await browser.newPage();
page.on("pageerror", (error) => process.stderr.write(`${error.message}\n`));
page.on("console", (msg) => {
  if (msg.type() === "error") {
    process.stderr.write(`${msg.text()}\n`);
  }
});
type Job = Parameters<Window["judge"]["run"]>[0];
const sample = [{ id: "sample", input: "17 25\n", expected: "42" }];
const sum: Record<LanguageFamily, string> = {
  c: '#include <stdio.h>\nint main(void){int a,b;scanf("%d%d",&a,&b);printf("%d\\n",a+b);}',
  cpp: '#include <iostream>\nint main(){int a,b;std::cin>>a>>b;std::cout<<a+b<<"\\n";}',
  python: "print(sum(map(int,input().split())))",
};
async function run(job: Job): Promise<RunReport> {
  return await page.evaluate(async (data) => await globalThis.window.judge.run(data), job);
}
function executed(report: RunReport) {
  assert.equal(report.kind, "executed", JSON.stringify(report));
  return report.tests;
}
async function sums(family: LanguageFamily): Promise<void> {
  for (const temperature of ["cold", "warm"]) {
    const start = performance.now();
    const [test] = executed(await run({ family, source: sum[family], tests: sample }));
    assert.equal(test?.verdict, "OK", JSON.stringify(test));
    const compileMs = await page.evaluate(() => globalThis.window.judge.timing.compileMs);
    process.stdout.write(
      `${family} ${temperature} A+B ${Math.round(performance.now() - start)} ms (compile ${Math.round(compileMs)} ms)\n`,
    );
  }
}
async function checkLegacyCpp(): Promise<void> {
  const language = { family: "cpp", kind: "gcc", version: "4.4.3" } as const;
  const report = await run({
    ...language,
    source: sum.cpp.replace("int a,b", "long long a,b"),
    tests: [{ id: "wide", input: "3000000000 25", expected: "3000000025" }],
  });
  assert.equal(executed(report)[0]?.verdict, "OK");
  assert.equal(report.approximate, false);
  const modern = await run({
    ...language,
    source: "int main(){auto value = 42; return value;}",
    tests: sample,
  });
  assert.equal(modern.kind, "compileError");
  assert.equal(modern.approximate, false);
}
async function cancellation(): Promise<void> {
  for (const stage of ["compile", "test"]) {
    await page.evaluate((value) => {
      globalThis.window.judge.cancelDuring(value);
    }, stage);
    const reason = await page.evaluate(async (tests) => {
      try {
        await globalThis.window.judge.run({
          family: "cpp",
          source: "#include <iostream>\nint main(){for(;;){}}",
          tests,
        });
      } catch (error) {
        return error instanceof Error &&
          Object.prototype.toString.call(error) === "[object DOMException]"
          ? error.name
          : "unexpected";
      }
      return "completed";
    }, sample);
    assert.equal(reason, "AbortError");
  }
  await page.evaluate(() => {
    globalThis.window.judge.cancelDuring("");
  });
  assert.equal(
    executed(await run({ family: "cpp", source: sum.cpp, tests: sample }))[0]?.verdict,
    "OK",
  );
}
async function compilationCount(): Promise<number> {
  return await page.evaluate(() => globalThis.window.judge.timing.compilations);
}
async function checkPythonScript(): Promise<void> {
  const source = `import sys
from pathlib import Path
# Привет, мир 🌍
print(__file__, sys.argv, Path("marker").exists())
print(Path(__file__).read_text(encoding="utf-8"), end="")
Path("marker").touch()
Path(__file__).unlink()
sys.argv.append("changed")`;
  const expected = `main.py ['main.py'] False\n${source}`;
  const tests = ["first", "second"].map((id) => ({ id, input: "", expected }));
  const before = await compilationCount();
  const report = executed(await run({ family: "python", source, tests }));
  assert.equal(await compilationCount(), before + 1);
  for (const test of report) {
    assert.equal(test.verdict, "OK", JSON.stringify(test));
    assert.equal(test.stdout, expected);
  }
  assert.equal(report.length, 2);
}
async function pythonLimits(): Promise<void> {
  const [mainModule, exception] = executed(
    await run({
      family: "python",
      source:
        'import __main__, pickle\nclass Item: pass\nif input() == "raise": raise ValueError("sample")\nprint(type(pickle.loads(pickle.dumps(Item()))) is __main__.Item)',
      tests: [
        { id: "main", input: "print", expected: "True" },
        { id: "traceback", input: "raise", expected: "" },
      ],
    }),
  );
  assert.equal(mainModule?.verdict, "OK", JSON.stringify(mainModule));
  assert.equal(exception?.verdict, "RT");
  assert.match(
    exception.stderr,
    /File "main\.py", line 3[\s\S]*raise ValueError\("sample"\)[\s\S]*ValueError: sample/u,
  );
  assert.doesNotMatch(exception.stderr, /__bj_run/u);
  const [out] = executed(
    await run({
      family: "python",
      source: "bytearray(200*1024*1024)",
      tests: [{ id: "oom", input: "", expected: "" }],
      limits: { memoryBytes: 1024 * 1024, timeMs: 2000 },
    }),
  );
  assert.equal(out?.verdict, "ML");
}
async function isolation(page: Page): Promise<void> {
  await page.evaluate(() => {
    globalThis.localStorage.setItem("probe", "host");
  });
  const source = `from js import globalThis
import asyncio
async def inspect():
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
    try:
        await globalThis.fetch("${origin}/probe")
        print("accessible")
    except Exception:
        print("denied")
asyncio.get_event_loop().run_until_complete(inspect())`;
  const [test] = executed(
    await run({
      family: "python",
      source,
      tests: [{ id: "opaque", input: "", expected: "null denied denied denied" }],
    }),
  );
  assert.equal(test?.verdict, "OK", JSON.stringify(test));
  assert.equal(probe.requests, 0);
}

try {
  process.stdout.write(`Full Chromium ${browser.version()}\n`);
  await page.goto(origin);
  await page.waitForFunction(() => Boolean(globalThis.window.judge));
  assert.equal(await page.locator("iframe").count(), 0);
  assert.equal(
    await page.evaluate(() =>
      globalThis.performance
        .getEntriesByType("resource")
        .some((entry) => entry.name.includes("/assets/")),
    ),
    false,
  );
  for (const language of ["c", "cpp", "python"] as const) {
    await sums(language);
  }
  const wa = await run({
    family: "c",
    source: sum.c,
    tests: [{ id: "wa", input: "1 2", expected: "4" }],
  });
  assert.equal(executed(wa)[0]?.verdict, "WA");
  assert.ok(wa.approximate);
  for (const family of ["cpp", "python"] as const) {
    const ce = await run({ family, source: "syntax error ?", tests: sample });
    assert.equal(ce.kind, "compileError");
    assert.ok(ce.compilerLog.length > 0);
    assert.ok(ce.approximate);
  }
  await checkPythonShutdown(run);
  await checkCustomFailures(run);
  await checkPythonScript();
  await pythonLimits();
  await checkPythonTimeout(run);
  await checkLegacyCpp();
  await checkCppExceptions(run);
  await checkCompilerOptions(run);
  await checkNativeLimits(run);
  await checkStackLimits(run);
  for (const family of ["c", "cpp", "python"] as const) {
    await checkOutputLimits(run, family);
  }
  await isolation(page);
  await cancellation();
  await page.evaluate(() => {
    globalThis.window.judge.dispose();
  });
  assert.equal(await page.locator("iframe").count(), 0);
  await brokenAssets(page);
  assert.equal(probe.requests, 0);
  assert.equal(
    executed(await run({ family: "c", source: sum.c, tests: sample }))[0]?.verdict,
    "OK",
  );
  await manifestRecovery(page);
  process.stdout.write("Browser runner checks passed\n");
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
