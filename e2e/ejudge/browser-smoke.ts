import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { env, stdout } from "node:process";

const upstream = new URL(env["EJUDGE_URL"] ?? "");
if (upstream.protocol !== "http:" || upstream.hostname !== "127.0.0.1") {
  throw new Error("The browser test requires a loopback Docker stand");
}

const bundle = await Bun.build({
  entrypoints: ["packages/provider-ejudge/tests/live/browser-participant.ts"],
  target: "browser",
  tsconfig: "tsconfig.json",
});
const client = bundle.outputs[0];
if (client === undefined) {
  throw new Error("Missing browser test bundle");
}

const result = Promise.withResolvers<string>();
// Serve the test and forward its real HTTP requests to the Docker stand on the same origin.
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(req) {
    const pathname = new URL(req.url).pathname;
    if (pathname === "/cgi-bin/new-client") {
      return await fetch(new URL(pathname, upstream), {
        method: req.method,
        headers: req.headers,
        body: req.body,
        redirect: "manual",
      });
    }
    if (pathname === "/client.js") {
      return new Response(client);
    }
    if (pathname === "/result" && req.method === "POST") {
      result.resolve(await req.text());
      return new Response(null, { status: 204 });
    }
    return new Response('<script type="module" src="/client.js"></script>', {
      headers: { "content-type": "text/html" },
    });
  },
});

const profile = await mkdtemp(path.join(tmpdir(), "bj-chromium-"));
const timeout = setTimeout(() => {
  result.resolve("Chromium timed out");
}, 30_000);
try {
  const browser = Bun.spawn(
    [
      env["CHROME_BIN"] ?? "google-chrome",
      "--headless",
      `--user-data-dir=${profile}`,
      server.url.href,
    ],
    { stdout: "ignore", stderr: "ignore" },
  );
  try {
    const describeExit = async () => {
      const code = await browser.exited;
      return `Chromium exited (${code})`;
    };
    const outcome = await Promise.race([result.promise, describeExit()]);
    if (outcome !== "pass") {
      throw new Error(`Browser fetch regression: ${outcome}`);
    }
    stdout.write("Chromium: login, standings, clarification list and read passed\n");
  } finally {
    browser.kill();
    await browser.exited;
  }
} finally {
  clearTimeout(timeout);
  await server.stop(true);
  await rm(profile, { recursive: true, force: true });
}
