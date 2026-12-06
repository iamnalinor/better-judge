import { cpSync, existsSync, globSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import manifest from "../package.json" with { type: "json" };
import { rewriteWorkspaceImports } from "./workspace-imports.ts";

const packageDir = path.join(import.meta.dirname, "..");
const dist = path.join(packageDir, "dist");
const exportsBySubpath = Object.entries<string | { default: string; types: string }>(
  manifest.exports,
);

const copyWorkspaceOutput = (): void => {
  const packages = new Set(exportsBySubpath.map(([subpath]) => subpath.split("/", 2)[1]));
  for (const name of packages) {
    if (name === undefined) {
      throw new Error("Expected a workspace name in every export subpath.");
    }
    cpSync(path.join(packageDir, "..", name, "dist"), path.join(dist, name), { recursive: true });
  }
};

const copyUiStyles = (): void => {
  const css = readFileSync(path.join(packageDir, "../ui/src/source.css"), "utf8");
  const workspaceScan = '@source "../dist";';
  if (!css.includes(workspaceScan)) {
    throw new Error("Update the packaged Tailwind scan path for ui/source.css.");
  }
  writeFileSync(path.join(dist, "ui", "source.css"), css.replace(workspaceScan, '@source ".";'));
};

const rewriteOutput = (): void => {
  const targets = new Map(
    exportsBySubpath.map(([subpath, entry]) => [
      `@better-judge/${subpath.slice(2)}`,
      path.join(packageDir, typeof entry === "string" ? entry : entry.default),
    ]),
  );
  const files = globSync("**/*.{js,mjs,cjs,ts,mts,cts}", { cwd: dist });
  for (const file of files) {
    const filename = path.join(dist, file);
    const source = readFileSync(filename, "utf8");
    const rewritten = rewriteWorkspaceImports(source, filename, targets);
    if (rewritten !== source) {
      writeFileSync(filename, rewritten);
    }
  }
};

const checkExportTargets = (): void => {
  const targets = exportsBySubpath.flatMap(([, entry]) =>
    typeof entry === "string" ? entry : [entry.default, entry.types],
  );
  for (const target of targets) {
    if (!target.startsWith("./dist/") || !existsSync(path.join(packageDir, target))) {
      throw new Error(`Missing package export target: ${target}`);
    }
  }
};

if (import.meta.main) {
  rmSync(dist, { recursive: true, force: true });
  copyWorkspaceOutput();
  copyUiStyles();
  rewriteOutput();
  checkExportTargets();
}
