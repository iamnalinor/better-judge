import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const workspaceAliases = [
  {
    find: /^@better-judge\/([^/]+)\/([^.?]+)$/,
    replacement: fileURLToPath(new URL("packages/$1/src/$2.ts", import.meta.url)),
  },
  {
    find: /^@better-judge\/([^/]+)$/,
    replacement: fileURLToPath(new URL("packages/$1/src/index.ts", import.meta.url)),
  },
];

export default defineConfig({
  resolve: {
    alias: workspaceAliases,
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          environment: "node",
          include: ["{packages,apps}/*/tests/**/*.{test,spec}.{ts,tsx}"],
          exclude: ["packages/ui/tests/**"],
        },
      },
      {
        extends: true,
        test: {
          name: "ui",
          css: false,
          environment: "jsdom",
          include: ["packages/ui/tests/**/*.{test,spec}.{ts,tsx}"],
          setupFiles: ["packages/ui/tests/support/setup.ts"],
        },
      },
    ],
  },
});
