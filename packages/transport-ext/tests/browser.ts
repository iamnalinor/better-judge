import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { buildExtension } from "./support/extension.ts";
import {
  type FirefoxCertificate,
  launchChromium,
  launchFirefox,
  type RunningBrowser,
} from "./support/launch.ts";
import { type PageReport, type Scenario, SUBMISSION } from "./support/scenario.ts";
import { type Drop, type JudgeServer, startJudge, type Tls } from "./support/server.ts";

const DEADLINE_MS = 90_000;
/**
Usage: `browser.ts <chromium|firefox> [binary] [no-happy-eyeballs]`.

Firefox release users have Happy Eyeballs, which treats every new connection as reused. Check both
modes: they open connections in different ways.
*/
const [engine = "chromium", binary, mode] = process.argv.slice(2);
const hasHappyEyeballs = mode !== "no-happy-eyeballs";

type Case = Scenario & { readonly judge: JudgeServer };
type StartJudge = (
  drop: Drop,
  options?: { readonly tls?: Tls; readonly host?: string },
) => Promise<JudgeServer>;

const createTls = async (directory: string): Promise<Tls> => {
  const key = path.join(directory, "key.pem");
  const cert = path.join(directory, "cert.pem");
  const request =
    "req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=127.0.0.1 -addext basicConstraints=critical,CA:FALSE";
  const files = ["-addext", "subjectAltName=IP:127.0.0.1", "-keyout", key, "-out", cert];
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- A test-only certificate from the developer's own OpenSSL.
  execFileSync("openssl", [...request.split(" "), ...files], { stdio: "ignore" });
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Both files were created above.
  return { key: await readFile(key), cert: await readFile(cert) };
};

const createCases = async (tls: Tls, start: StartJudge): Promise<readonly Case[]> => {
  const drops = ["fin", "cut", "rst"] satisfies Drop[];
  const servers = ["http", "https"].flatMap((scheme) => drops.map((drop) => ({ scheme, drop })));
  // Guarded cases go first, while the browser still has no rules at all.
  const plans = [
    ...servers.flatMap((server) => [4, 0].map((reads) => ({ ...server, reads, hasRule: true }))),
    ...servers.map((server) => ({ ...server, reads: 4, hasRule: false })),
  ];
  return await Promise.all(
    plans.map(async ({ scheme, drop, reads, hasRule }) => {
      const judge = await start(drop, scheme === "https" ? { tls } : {});
      const name = `${scheme} ${drop}, ${reads} reads before, ${hasRule ? "with" : "no"} rule`;
      return { name, origin: judge.origin, hasRule, reads, judge };
    }),
  );
};

const launch = async (
  directory: string,
  {
    extension,
    port,
    certificate,
  }: {
    readonly extension: string;
    readonly port: number;
    readonly certificate: FirefoxCertificate;
  },
): Promise<RunningBrowser> => {
  const profile = path.join(directory, "profile");
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- A temporary directory created by this script.
  await mkdir(profile);
  return engine === "firefox"
    ? await launchFirefox(binary ?? "firefox", {
        extension,
        profile,
        port,
        certificate,
        hasHappyEyeballs,
      })
    : await launchChromium(binary, { extension, profile });
};

const waitFor = async <T>(what: string, read: () => T | undefined): Promise<T> => {
  const deadline = Date.now() + DEADLINE_MS;
  while (Date.now() < deadline) {
    const value = read();
    if (value !== undefined) {
      return value;
    }
    await delay(50);
  }
  throw new Error(`Timed out waiting for ${what}`);
};

/** Firefox needs an interim reply to a POST; HTTP forbids asking for one without a body. */
const expectation = (method: string, hasRule: boolean): string | undefined =>
  engine === "firefox" && hasRule && method === "POST" ? "100-continue" : undefined;

const checkHeaders = ({ name, hasRule, judge: { requests } }: Case): void => {
  for (const { method, headers } of requests) {
    assert.equal(headers["cookie"], undefined, `${name}: no cookies`);
    assert.equal(headers["referer"], undefined, `${name}: no referrer`);
    assert.equal(headers["connection"]?.toLowerCase() === "close", hasRule, `${name}: header`);
    assert.equal(headers["expect"], expectation(method, hasRule), `${name}: Expect of ${method}`);
  }
};

const checkCase = (testCase: Case, report: PageReport): void => {
  const { name, hasRule, judge } = testCase;
  const { requests } = judge;
  const posts = requests.filter(({ method }) => method === "POST");
  const connections = new Set(requests.map(({ connection }) => connection)).size;
  process.stdout.write(
    `  ${name}: POST received ${posts.length} time(s), ${requests.length} requests on ${connections} connections\n`,
  );
  assert.equal(report.submissions[name]?.kind, "offline", name);
  checkHeaders(testCase);
  assert.ok(
    posts.every(({ body }) => body === SUBMISSION),
    `${name}: body`,
  );
  if (hasRule) {
    assert.equal(connections, requests.length, `${name}: connection reuse`);
    assert.equal(posts.length, 1, `${name}: the submission must arrive exactly once`);
  } else {
    assert.ok(posts.length > 1, `${name}: the control group must catch a repeated submission`);
  }
};

const checkPlain = (report: PageReport, plain: JudgeServer, foreign: JudgeServer): void => {
  const { checks } = report;
  assert.equal(checks["binaryUrl"], `${plain.origin}/binary`);
  assert.deepEqual(checks["binary"], [0, 255, 13, 10, 208]);
  const expected = {
    redirect: { kind: "protocol", code: "redirect" },
    timeout: { kind: "timeout" },
    cancelled: { name: "AbortError" },
    foreign: { kind: "forbidden", code: "host_permission" },
  };
  for (const [name, outcome] of Object.entries(expected)) {
    assert.partialDeepStrictEqual(checks[name], outcome, name);
  }
  const redirected = plain.requests.filter(({ path: url }) => url.includes("redirected"));
  assert.equal(redirected.length, 0, "the redirect is not followed");
  assert.equal(foreign.requests.length, 0, "nothing reaches a server without host permission");
};

const directory = await mkdtemp(path.join(tmpdir(), "bj-transport-ext-"));
const servers: JudgeServer[] = [];
const start: StartJudge = async (drop, options) => {
  const judge = await startJudge(drop, options);
  servers.push(judge);
  return judge;
};
let running: RunningBrowser | undefined;
try {
  const tls = await createTls(directory);
  const cases = await createCases(tls, start);
  const plain = await start("fin");
  // Uses HTTPS so the transport reaches the host-permission check instead of refusing plain HTTP.
  const foreign = await start("fin", { host: "127.0.0.2", tls });
  const control = await start("fin");
  const extension = path.join(directory, "extension");
  await buildExtension(extension, {
    resultUrl: `${control.origin}/result`,
    scenarios: cases.map(({ name, origin, hasRule, reads }) => ({ name, origin, hasRule, reads })),
    plainOrigin: plain.origin,
    foreignOrigin: foreign.origin,
  });
  const marionette = await start("fin");
  marionette.close();
  const secure = cases
    .map(({ origin }) => new URL(origin))
    .filter(({ protocol }) => protocol === "https:");
  running = await launch(directory, {
    extension,
    port: Number(new URL(marionette.origin).port),
    certificate: { pem: tls.cert.toString(), ports: secure.map(({ port }) => Number(port)) },
  });
  process.stdout.write(`${running.version}\n`);
  const result = await waitFor("the extension report", () => control.requests[0]);
  const report = JSON.parse(result.body) as PageReport;
  assert.equal(report.error, undefined);
  for (const testCase of cases) {
    checkCase(testCase, report);
  }
  checkPlain(report, plain, foreign);
  const fromPage = await waitFor("the ordinary page", () =>
    plain.requests.find(({ path: url }) => url === "/from-page"),
  );
  assert.notEqual(fromPage.headers["connection"]?.toLowerCase(), "close");
  assert.equal(fromPage.headers["expect"], undefined);
  process.stdout.write("  redirect, timeout, cancellation, permission and ordinary page: ok\n");
} finally {
  try {
    await running?.close();
  } finally {
    for (const server of servers) {
      server.close();
    }
    await rm(directory, { recursive: true, force: true, maxRetries: 5 });
  }
}
