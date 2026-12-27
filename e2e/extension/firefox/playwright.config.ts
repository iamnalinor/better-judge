import { defineConfig } from "@playwright/test";

import extensionConfig from "../playwright.config";
import { isHeaded } from "./marionette";

/** Runs the test build in the Firefox named by `BJ_FIREFOX`, see docs/extension.md. */
export default defineConfig({
  ...extensionConfig,
  testDir: ".",
  // The popup test moves the real mouse, so it needs a window: BJ_HEADED=1.
  testIgnore: isHeaded ? [] : "popup.spec.ts",
});
