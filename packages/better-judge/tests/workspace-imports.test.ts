import { expect, test } from "vitest";

import { rewriteWorkspaceImports } from "../scripts/workspace-imports.ts";

const targets = new Map([
  ["@better-judge/contract", "/dist/contract/index.js"],
  ["@better-judge/ui/react-router", "/dist/ui/react-router/index.js"],
]);

test("rewrites workspace specifiers in JavaScript and declarations", () => {
  const declaration = [
    'export type { ProviderError } from "@better-judge/contract";',
    'export type Routes = import("@better-judge/ui/react-router").Routes;',
    'export type Element = import("react").ReactElement;',
  ].join("\n");
  expect(rewriteWorkspaceImports(declaration, "/dist/adapters/deep/index.d.ts", targets)).toBe(
    [
      'export type { ProviderError } from "../../contract/index.js";',
      'export type Routes = import("../../ui/react-router/index.js").Routes;',
      'export type Element = import("react").ReactElement;',
    ].join("\n"),
  );

  const javascript = [
    'import { providerError } from "@better-judge/contract";',
    'export const load = () => import("@better-judge/ui/react-router");',
  ].join("\n");
  expect(rewriteWorkspaceImports(javascript, "/dist/ui/index.js", targets)).toBe(
    [
      'import { providerError } from "../contract/index.js";',
      'export const load = () => import("./react-router/index.js");',
    ].join("\n"),
  );
});

test("rejects workspace imports outside the published package", () => {
  expect(() =>
    rewriteWorkspaceImports(
      'export * from "@better-judge/provider-mock";',
      "/dist/adapters/index.js",
      targets,
    ),
  ).toThrow("@better-judge/provider-mock");
});
