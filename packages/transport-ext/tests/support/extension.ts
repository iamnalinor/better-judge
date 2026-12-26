import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { ExtensionConfig } from "./scenario.ts";

const MANIFEST = {
  manifest_version: 3,
  name: "Better Judge transport test",
  version: "1.0.0",
  permissions: ["declarativeNetRequestWithHostAccess"],
  host_permissions: ["http://127.0.0.1/*", "https://127.0.0.1/*"],
  // Firefox runs `scripts`, Chromium runs `service_worker`; each ignores the other key.
  background: { service_worker: "background.js", scripts: ["background.js"] },
  // The Firefox default policy also upgrades every http: request of the page to https:.
  content_security_policy: { extension_pages: "script-src 'self'" },
  browser_specific_settings: {
    gecko: { id: "transport-test@better-judge.invalid", strict_min_version: "128.0" },
  },
};

/** Bundles the page against the built `dist` of this package, the way an application would. */
export const buildExtension = async (directory: string, config: ExtensionConfig): Promise<void> => {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- A temporary directory created by the test.
  await mkdir(directory, { recursive: true });
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- The repository already runs on this Bun.
  execFileSync("bun", [
    "build",
    fileURLToPath(new URL("page.ts", import.meta.url)),
    "--target=browser",
    "--outfile",
    path.join(directory, "page.js"),
  ]);
  const files = {
    "manifest.json": JSON.stringify({
      ...MANIFEST,
      permissions: [...MANIFEST.permissions, ...(config.isPredictionDisabled ? ["privacy"] : [])],
    }),
    "config.json": JSON.stringify(config),
    "app.html": '<!doctype html><script type="module" src="page.js"></script>',
    "background.js":
      'chrome.runtime.onInstalled.addListener(() => chrome.tabs.create({ url: "app.html" }));',
  };
  for (const [name, content] of Object.entries(files)) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- The file names are the fixed keys above.
    await writeFile(path.join(directory, name), content);
  }
};
