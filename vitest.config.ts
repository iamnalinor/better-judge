import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^@better-judge\/([^/]+)$/,
        replacement: fileURLToPath(new URL("packages/$1/src/index.ts", import.meta.url)),
      },
    ],
  },
  test: {
    include: ["{packages,apps}/*/tests/**/*.{test,spec}.{ts,tsx}"],
  },
});
