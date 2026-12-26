// Usage: node run.ts chromium|firefox <browser binary> <stand origin> <scenario>. See README.md.
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";

import { checkBackgroundTab } from "./harness/background-tab.ts";
import { startChromium } from "./harness/chromium.ts";
import { checkDrops } from "./harness/drops.ts";
import { startFirefox } from "./harness/firefox.ts";
import { startFront } from "./harness/front.ts";
import { checkIsolation } from "./harness/isolation.ts";
import { checkLifetime } from "./harness/lifetime.ts";
import { checkNoGrant } from "./harness/no-grant.ts";
import { checkRequests } from "./harness/requests.ts";

const SCENARIOS: Record<
  string,
  { run: SpikeScenario; host?: string; hasHostPermission?: boolean }
> = {
  requests: { run: checkRequests },
  lifetime: { run: checkLifetime },
  "drops-without-rules": { run: checkDrops({ rules: "none" }) },
  "drops-with-rules": { run: checkDrops({ rules: "tab" }) },
  // The control: the same rules when the extension does have access to the host.
  "drops-with-rules-and-host": { run: checkDrops({ rules: "tab" }), hasHostPermission: true },
  "drops-past-tab-without-rules": { run: checkDrops({ rules: "none", isPastTab: true }) },
  "drops-past-tab-with-rules": { run: checkDrops({ rules: "page", isPastTab: true }) },
  "drops-past-tab-with-rules-and-host": {
    run: checkDrops({ rules: "page", isPastTab: true }),
    hasHostPermission: true,
  },
  // Service workers need a secure context, and browsers trust the loopback address.
  isolation: { run: checkIsolation, host: "127.0.0.1" },
  "no-grant": { run: checkNoGrant },
  "background-tab": { run: checkBackgroundTab },
};

const [name, binary, judge, scenarioName = ""] = process.argv.slice(2);
const scenario = SCENARIOS[scenarioName];
if (binary === undefined || judge === undefined || scenario === undefined) {
  throw new Error(
    `Usage: node run.ts chromium|firefox <binary> <stand origin> ${Object.keys(SCENARIOS).join("|")}`,
  );
}
if (!["127.0.0.1", "localhost"].includes(new URL(judge).hostname)) {
  throw new Error("The spike submits solutions, so it accepts only a local stand");
}

const work = await mkdtemp(path.join(tmpdir(), "bj-tab-spike-"));
const extension = path.join(work, "extension");
await cp(path.join(import.meta.dirname, "extension"), extension, { recursive: true });
if (scenario.hasHostPermission === true) {
  const file = path.join(extension, "manifest.json");
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- A temporary directory of this run.
  const manifest = JSON.parse(await readFile(file, "utf8")) as object;
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- A temporary directory of this run.
  await writeFile(file, JSON.stringify({ ...manifest, host_permissions: ["http://judge.test/*"] }));
}
const start = name === "firefox" ? startFirefox : startChromium;
const front = await startFront(judge);
const browser = await start({ binary, extension, profile: path.join(work, "profile") });
try {
  const page = "/cgi-bin/new-client?contest_id=1";
  const result = await scenario.run({
    browser,
    front,
    judge,
    url: `http://${scenario.host ?? "judge.test"}:${front.port}${page}`,
    otherUrl: `http://other.test:${front.port}${page}`,
  });
  process.stdout.write(`${JSON.stringify(result, undefined, 2)}\n`);
} finally {
  await browser.close();
  front.close();
  await rm(work, { recursive: true, force: true, maxRetries: 5 });
}
