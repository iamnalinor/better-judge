import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  globSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { isBuiltin } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import ts from "typescript";

// eslint-disable-next-line import-x/no-relative-packages -- Install the exact TypeScript version used by the root toolchain.
import rootManifest from "../../../package.json" with { type: "json" };
import manifest from "../package.json" with { type: "json" };
import { verifyUi } from "./verify-ui.ts";

const packageDir = path.join(import.meta.dirname, "..");
const repo = path.join(packageDir, "..", "..");
const declaredDependencies = new Set([
  ...Object.keys(manifest.dependencies),
  ...Object.keys(manifest.peerDependencies),
]);
const browserExports = new Set(["./ui/react-router", "./ui/source.css"]);
const nodeImports = Object.keys(manifest.exports)
  .filter((entry) => !browserExports.has(entry))
  .map((entry) => `import "${manifest.name}${entry.slice(1)}";`)
  .join("\n");

const source = `import { providerError, summarizeLocalRun, type ProviderError, type RunReport }
  from "@iamnalinor/better-judge/contract";

const error: ProviderError = providerError({ kind: "timeout", retryable: true }, undefined);
const report: RunReport = { kind: "executed", tests: [], approximate: false };
if (error.kind !== "timeout" || summarizeLocalRun(report).kind !== "executed") {
  throw new Error("Contract returned unexpected results");
}
`;

const assertExportTargets = (files: ReadonlySet<string>): void => {
  for (const [exportName, entry] of Object.entries(manifest.exports)) {
    if (typeof entry === "string" && !browserExports.has(exportName)) {
      throw new Error(`Add a consumer check for the asset export ${exportName}.`);
    }
    const targets = typeof entry === "string" ? [entry] : [entry.default, entry.types];
    for (const target of targets) {
      assert.ok(files.has(`package/${target.slice(2)}`), `Missing ${exportName}: ${target}`);
    }
  }
};

const assertArchiveLayout = (tarball: string): void => {
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- The local or CI toolchain supplies tar.
  const files = execFileSync("tar", ["-tzf", tarball], { encoding: "utf8" }).trim().split("\n");
  const metadata = new Set(["package/package.json", "package/README.md", "package/LICENSE"]);
  for (const file of files) {
    if (metadata.has(file)) {
      continue;
    }
    const forbiddenSegment = /(?:^|\/)(?:src|tests?|\.env[^/]*|tsconfig[^/]*)(?:\/|$)/u;
    if (!file.startsWith("package/dist/") || forbiddenSegment.test(file)) {
      throw new Error(`Unexpected file in package: ${file}`);
    }
  }
  assertExportTargets(new Set(files));
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- The local or CI toolchain supplies tar.
  const license = execFileSync("tar", ["-xOzf", tarball, "package/LICENSE"]);
  assert.deepEqual(license, readFileSync(path.join(repo, "LICENSE")));
  console.log(`Validated ${files.length} archive files, including all export targets and LICENSE.`);
};

const assertNoUiPeers = (cwd: string): void => {
  const uiPeers = Object.keys(manifest.peerDependenciesMeta);
  const modules = globSync("**/package.json", { cwd: path.join(cwd, "node_modules") });
  for (const name of uiPeers) {
    const manifestPath = `${name}/package.json`;
    if (
      modules.some(
        (file) => file === manifestPath || file.endsWith(`/node_modules/${manifestPath}`),
      )
    ) {
      throw new Error(`The contract consumer unexpectedly installed ${name}.`);
    }
  }
  console.log("The contract consumer installed no UI peers.");
};

const install = (cwd: string, packages: string[]): void => {
  execFileSync(
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- The local or CI toolchain supplies npm.
    "npm",
    ["install", "--ignore-scripts", "--no-audit", "--no-fund", ...packages],
    { cwd, stdio: "inherit" },
  );
};

const createConsumer = (cwd: string, tarball: string, additional: string[] = []): void => {
  mkdirSync(cwd);
  writeFileSync(
    path.join(cwd, "package.json"),
    '{"name":"better-judge-smoke","private":true,"type":"module"}\n',
  );
  install(cwd, [tarball, `typescript@${rootManifest.devDependencies.typescript}`, ...additional]);
};

const assertModuleImports = (file: string, contents: string, files: ReadonlySet<string>): void => {
  for (const { fileName } of ts.preProcessFile(contents, true, true).importedFiles) {
    if (fileName.startsWith(".")) {
      // The tsc checks handle declaration specifiers using TypeScript's extension substitution.
      if (!file.endsWith(".d.ts")) {
        const target = path.normalize(path.join(path.dirname(file), fileName));
        assert.ok(files.has(target), `Missing local runtime import ${fileName} in ${file}`);
      }
    } else if (!isBuiltin(fileName)) {
      const name = fileName
        .split("/")
        .slice(0, fileName.startsWith("@") ? 2 : 1)
        .join("/");
      assert.ok(declaredDependencies.has(name), `Undeclared external ${fileName} in ${file}`);
    }
  }
};

const assertInstalledArchive = (cwd: string): void => {
  const installed = path.join(cwd, "node_modules", manifest.name);
  assert.ok(
    lstatSync(installed).isDirectory(),
    "Expected an unpacked package inside the consumer.",
  );
  const metadata: unknown = JSON.parse(readFileSync(path.join(installed, "package.json"), "utf8"));
  assert.deepEqual(metadata, manifest);
  assert.equal(manifest.license, "PolyForm-Noncommercial-1.0.0");

  const files = new Set(globSync("dist/**/*.{js,mjs,cjs,ts,mts,cts,css,json}", { cwd: installed }));
  for (const file of files) {
    const contents = readFileSync(path.join(installed, file), "utf8");
    if (contents.includes("@better-judge/") || contents.includes("workspace:*")) {
      throw new Error(`Workspace reference leaked into installed file: ${file}`);
    }
    if (/\.[cm]?[jt]s$/u.test(file)) {
      assertModuleImports(file, contents, files);
    }
  }
};

const runNodeSmoke = (cwd: string, contents: string): void => {
  writeFileSync(path.join(cwd, "smoke.ts"), contents);
  execFileSync(process.execPath, ["smoke.ts"], { cwd, stdio: "inherit" });
  execFileSync(
    process.execPath,
    [
      "node_modules/typescript/bin/tsc",
      "--noEmit",
      "--strict",
      "--noUncheckedSideEffectImports",
      "--target",
      "ESNext",
      "--module",
      "NodeNext",
      "smoke.ts",
    ],
    { cwd, stdio: "inherit" },
  );
};

const verifyConsumers = async (directory: string, tarball: string): Promise<void> => {
  const contract = path.join(directory, "contract");
  createConsumer(contract, tarball);
  assertInstalledArchive(contract);
  assertNoUiPeers(contract);
  runNodeSmoke(contract, source);
  console.log("The installed contract passed the Node.js runtime and TypeScript checks.");

  const ui = path.join(directory, "ui");
  createConsumer(ui, tarball, [
    "react@19.3.0",
    "react-dom@19.3.0",
    "@tanstack/react-query@5.108.6",
    "@types/react@19.3.3",
    "@types/react-dom@19.3.0",
    `vite@${rootManifest.devDependencies.vite}`,
    `tailwindcss@${rootManifest.devDependencies.tailwindcss}`,
    `@tailwindcss/vite@${rootManifest.devDependencies.tailwindcss}`,
  ]);
  assert.equal(
    globSync("**/react-router/package.json", { cwd: path.join(ui, "node_modules") }).length,
    0,
  );
  runNodeSmoke(ui, nodeImports);
  console.log(
    "Every Node-compatible export passed runtime and type resolution without React Router.",
  );
  install(ui, ["react-router@8.5.3"]);
  await verifyUi(ui);
};

const verifyPack = async (output?: string): Promise<void> => {
  const cwd = mkdtempSync(path.join(tmpdir(), "better-judge-pack-"));
  try {
    const fromRepo = path.relative(repo, cwd);
    if (!path.isAbsolute(fromRepo) && fromRepo.split(path.sep)[0] !== "..") {
      throw new Error("The temporary package consumer must be outside the repository.");
    }
    const filename = execFileSync(
      // eslint-disable-next-line sonarjs/no-os-command-from-path -- The local or CI toolchain supplies npm.
      "npm",
      ["pack", "--quiet", "--ignore-scripts", "--pack-destination", cwd],
      {
        cwd: packageDir,
        encoding: "utf8",
      },
    ).trim();
    const tarball = path.join(cwd, filename);
    assertArchiveLayout(tarball);
    await verifyConsumers(cwd, tarball);
    if (output !== undefined) {
      copyFileSync(tarball, output);
    }
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
};

await verifyPack(process.argv[2]);
