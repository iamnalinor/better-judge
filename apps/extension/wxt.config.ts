import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { defineConfig } from "wxt";

import { createManifest, E2E_COURSE_ORIGIN, E2E_NATIVE_ORIGIN } from "./manifest.ts";

const isE2e = process.env["WXT_E2E"] === "1";

export default defineConfig({
  srcDir: "src",
  // The test build has extra hosts, so it never shares a directory with the release build.
  outDir: isE2e ? "dist/e2e" : "dist",
  manifestVersion: 3,
  imports: false,
  hooks: {
    // WXT 0.21.5 still injects imports into workspace packages, where `storage` is a local name.
    "config:resolved": ({ config }) => {
      Object.assign(config.imports, { presets: [], imports: [] });
    },
  },
  zip: {
    name: "better-judge",
    // A copy of this directory cannot be built: the sources for a store are the whole repository.
    zipSources: false,
  },
  manifest: ({ browser }) =>
    createManifest(
      browser === "firefox" ? "firefox" : "chrome",
      isE2e,
      readFileSync("public/bj/runner/sandbox.html", "utf8"),
    ),
  vite: () => ({
    plugins: [react(), tailwindcss()],
    worker: { format: "es" },
    // Test servers get the role of the real sites only in the test build.
    define: {
      COURSE_TEST_ORIGIN: isE2e ? JSON.stringify(E2E_COURSE_ORIGIN) : "undefined",
      NATIVE_TEST_ORIGIN: isE2e ? JSON.stringify(E2E_NATIVE_ORIGIN) : "undefined",
    },
  }),
});
