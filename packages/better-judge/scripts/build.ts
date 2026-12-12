import { cpSync, existsSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

import { bundledWorkspaces, packageManifest as manifest } from "./package-manifest.ts";
import { rewriteWorkspaceImports } from "./workspace-imports.ts";

const packageDir = path.join(import.meta.dirname, "..");
const dist = path.join(packageDir, "dist");
const exportsBySubpath = Object.entries<string | { default: string; types: string }>(
  manifest.exports,
);

const copyWorkspaceOutput = (): void => {
  for (const name of bundledWorkspaces) {
    cpSync(path.join(packageDir, "..", name, "dist"), path.join(dist, name), { recursive: true });
  }
};

// Build the real Bun CLI against the installed JS engine entries. No workspace sources
// are available to the consumer, including the C input for the allocation monitor.
const buildRunnerCli = (): void => {
  const bin = path.join(packageDir, "../runner/bin");
  const output = path.join(dist, "bin");
  mkdirSync(output, { recursive: true });
  const memory = readFileSync(path.join(bin, "memory.c"), "utf8");
  for (const name of ["copy-assets", "publish", "tarball", "wasi-sdk"]) {
    const source = readFileSync(path.join(bin, name + ".ts"), "utf8")
      .replaceAll('"../src/', '"../runner/')
      .replaceAll('.ts", import.meta.url', '.js", import.meta.url')
      .replace('await readFile(new URL("memory.c", import.meta.url), "utf8")', () => JSON.stringify(memory))
      .replace('import.meta.dirname, "..", "..", "..", ".cache"', 'process.cwd(), ".cache"');
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: {
        target: ts.ScriptTarget.ESNext,
        module: ts.ModuleKind.ESNext,
        rewriteRelativeImportExtensions: true,
      },
    });
    writeFileSync(path.join(output, name + ".js"), outputText, {
      mode: name === "copy-assets" ? 0o755 : 0o644,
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
  buildRunnerCli();
  copyUiStyles();
  rewriteOutput();
  checkExportTargets();
}
