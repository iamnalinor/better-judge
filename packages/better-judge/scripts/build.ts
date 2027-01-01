import { execFileSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  globSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { bundledWorkspaces, packageManifest as manifest } from "./package-manifest.ts";
import { rewriteWorkspaceImports } from "./workspace-imports.ts";

const packageDir = path.join(import.meta.dirname, "..");
const dist = path.join(packageDir, "dist");
const exportsBySubpath = Object.entries<string | { default: string; types: string }>(
  manifest.exports,
);

const copyWorkspaceOutput = (): void => {
  for (const name of bundledWorkspaces) {
    const source = path.join(packageDir, "..", name, "dist");
    cpSync(source, path.join(dist, name), {
      recursive: true,
      // English is a separate workspace entry point. The standalone shell owns language selection.
      filter: (file) =>
        name !== "ui" ||
        !/^(?:english|i18n\/en)(?:[./]|$)/u.test(
          path.relative(source, file).split(path.sep).join("/"),
        ),
    });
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

const buildRunnerCli = (): void => {
  const binDir = path.join(dist, "bin");
  mkdirSync(binDir, { recursive: true });
  const entry = path.join(packageDir, "../runner/bin/copy-assets.ts");
  const outFile = path.join(binDir, "copy-assets.js");
  execFileSync(
    process.execPath,
    [
      "build",
      entry,
      "--target=bun",
      "--format=esm",
      "--external=browsercc",
      "--external=browsercc/dist/clang.js",
      "--external=pyodide",
      "--external=pyodide/package.json",
      `--outfile=${outFile}`,
    ],
    { stdio: "inherit" },
  );
  chmodSync(outFile, 0o755);
  copyFileSync(path.join(packageDir, "../runner/bin/memory.c"), path.join(binDir, "memory.c"));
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
  buildRunnerCli();
  rewriteOutput();
  checkExportTargets();
}
