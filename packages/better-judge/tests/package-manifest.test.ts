import { expect, test } from "vitest";

import { assertModuleImports } from "../scripts/module-imports.ts";
import { packageExports, runtimeDependencies } from "../scripts/package-manifest.ts";

test("merges runtime dependencies and excludes bundled imports", () => {
  expect(
    runtimeDependencies([
      { "@better-judge/contract": "workspace:*", katex: "0.19.1" },
      { marked: "18.4.0", katex: "0.19.1" },
    ]),
  ).toEqual({ katex: "0.19.1", marked: "18.4.0" });
});

test("rejects unbundled workspace references and conflicting versions", () => {
  expect(() => runtimeDependencies([{ "@better-judge/private": "1.0.0" }])).toThrow("Unbundled");
  expect(() => runtimeDependencies([{ other: "workspace:*" }])).toThrow("Unbundled");
  expect(() => runtimeDependencies([{ lib: "1.0.0" }, { lib: "2.0.0" }])).toThrow("Conflicting");
});

const check = (source: string): void => {
  assertModuleImports("editor.js", source, new Set());
};

test("checks actual imports while allowing workspace names in comments and strings", () => {
  expect(() => {
    check('// @better-judge/ui\nconst example = "workspace:*";');
  }).not.toThrow();
  expect(() => {
    check('import("@better-judge/ui");');
  }).toThrow("Workspace import");
  expect(() => {
    check('export * from "unknown-lib";');
  }).toThrow("Undeclared external");
});

test("publishes the editor entry only with Monaco and blocks incomplete alphas", () => {
  const subpath = "./ui/monaco-preload";
  expect(packageExports("0.0.0", {})).not.toHaveProperty([subpath]);
  expect(() => packageExports("0.1.0-alpha.1", {})).toThrow(subpath);
  expect(packageExports("0.1.0-alpha.1", { "monaco-editor": "0.58.0" })).toHaveProperty([subpath], {
    default: "./dist/ui/monaco-preload.js",
    types: "./dist/ui/monaco-preload.d.ts",
  });
});
