import { defineConfig } from "@playwright/test";
import { env } from "node:process";

// Playwright 1.65.1 otherwise attaches a page accessibility snapshot on failure.
env["PLAYWRIGHT_NO_COPY_PROMPT"] = "1";

const stands = [
  { tag: "v3.10.3", port: 8080 },
  { tag: "v3.14.0", port: 8081 },
];
const selected = env["EJUDGE_TAG"];
/** The address of the selected stand, when it is not from docker/compose.yml. */
const address = env["EJUDGE_URL"];

/** Runs the test build of the extension against the local eJudge stands, see docs/extension.md. */
export default defineConfig({
  testDir: ".",
  // They drive an ordinary Firefox and have their own config.
  testIgnore: "firefox/**",
  projects: stands
    .filter(({ tag }) => selected === undefined || tag === selected)
    .map(({ tag, port }) => ({
      name: tag,
      metadata: { tag, origin: address ?? `http://127.0.0.1:${port}` },
    })),
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
});
