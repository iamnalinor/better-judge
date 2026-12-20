import { type BrowserType, chromium, webkit } from "@playwright/test";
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

async function checkBrowser(engine: BrowserType): Promise<void> {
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

  try {
    const browser =
      engine === chromium ? await chromium.launch({ channel: "chromium" }) : await webkit.launch();

    const timeout = setTimeout(() => {
      result.resolve("timed out");
    }, 30_000);
    try {
      const page = await browser.newPage();
      await page.goto(server.url.href);
      const outcome = await result.promise;
      if (outcome !== "pass") {
        throw new Error(`${engine.name()} fetch regression: ${outcome}`);
      }
      stdout.write(`${engine.name()}: login, standings, clarification list and read passed\n`);
    } finally {
      clearTimeout(timeout);
      await browser.close();
    }
  } finally {
    await server.stop(true);
  }
}
for (const engine of [chromium, webkit]) {
  await checkBrowser(engine);
}
