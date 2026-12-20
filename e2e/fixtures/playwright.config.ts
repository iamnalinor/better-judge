import { defineConfig } from "@playwright/test";

import liveConfig, { browsers } from "../playwright.config";

export default defineConfig({
  ...liveConfig,
  testDir: ".",
  projects: [...browsers],
});
