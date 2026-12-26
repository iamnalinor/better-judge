import { defineConfig } from "@playwright/test";
import { env } from "node:process";
import { fileURLToPath } from "node:url";

import { manifest } from "./ejudge/stand-manifest";

// Playwright 1.65.1 otherwise attaches a page accessibility snapshot on failure.
env["PLAYWRIGHT_NO_COPY_PROMPT"] = "1";

const port = Number(env["BJ_APP_PORT"] ?? 19_262);
const baseURL = `http://127.0.0.1:${port}`;
const tags = Object.keys(manifest.contests[0]?.expected ?? {});
const selected = env["EJUDGE_TAG"];
if (selected !== undefined && !tags.includes(selected)) {
  throw new Error("Unknown eJudge tag");
}

export const browsers = [
  { name: "chromium", use: { browserName: "chromium", channel: "chromium" } },
  { name: "webkit", use: { browserName: "webkit" } },
  { name: "firefox", use: { browserName: "firefox" } },
] as const;

export default defineConfig({
  testDir: "./live",
  projects: tags
    .filter((tag) => selected === undefined || tag === selected)
    .flatMap((tag) =>
      browsers.map(({ name, use }) => ({ name: `${tag}-${name}`, use, metadata: { tag } })),
    ),
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 12_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    viewport: { width: 1440, height: 950 },
    screenshot: "off",
    trace: "off",
    video: "off",
    actionTimeout: 12_000,
  },
  webServer: {
    command: `bun run --cwd ../apps/mock preview --host 127.0.0.1 --port ${port} --strictPort`,
    cwd: fileURLToPath(new URL(".", import.meta.url)),
    url: baseURL,
    timeout: 120_000,
  },
});
