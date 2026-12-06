import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["{packages,apps}/**/*.{test,spec}.{ts,tsx}"],
    // Temporary while the monorepo only contains empty package stubs; remove once the first tests land.
    passWithNoTests: true,
  },
});
