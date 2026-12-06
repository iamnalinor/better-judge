import { execFileSync } from "node:child_process";
import { copyFileSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// eslint-disable-next-line import-x/no-relative-packages -- Install the exact TypeScript version used by the root toolchain.
import rootManifest from "../../../package.json" with { type: "json" };
import manifest from "../package.json" with { type: "json" };

const packageDir = path.join(import.meta.dirname, "..");
const repo = path.join(packageDir, "..", "..");
const source = `import { providerError, summarizeLocalRun, type ProviderError, type RunReport }
  from "@iamnalinor/better-judge/contract";

const error: ProviderError = providerError({ kind: "timeout", retryable: true }, undefined);
const report: RunReport = { kind: "executed", tests: [], approximate: false };
if (error.kind !== "timeout" || summarizeLocalRun(report).kind !== "executed") {
  throw new Error("Contract returned unexpected results");
}
`;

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
  console.log(files.join("\n"));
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

const verifyConsumer = (cwd: string, tarball: string): void => {
  writeFileSync(
    path.join(cwd, "package.json"),
    '{"name":"better-judge-smoke","private":true,"type":"module"}\n',
  );
  execFileSync(
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- The local or CI toolchain supplies npm.
    "npm",
    [
      "install",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      tarball,
      `typescript@${rootManifest.devDependencies.typescript}`,
    ],
    { cwd, stdio: "inherit" },
  );
  assertNoUiPeers(cwd);
  const installed = path.join(cwd, "node_modules", manifest.name);
  for (const file of [
    "package.json",
    ...globSync("dist/**/*.{js,mjs,cjs,ts,mts,cts,css,json}", { cwd: installed }),
  ]) {
    const content = readFileSync(path.join(installed, file), "utf8");
    if (content.includes("@better-judge/") || content.includes("workspace:*")) {
      throw new Error(`Workspace reference leaked into installed file: ${file}`);
    }
  }
  writeFileSync(path.join(cwd, "smoke.ts"), source);
  execFileSync(process.execPath, ["smoke.ts"], { cwd, stdio: "inherit" });
  execFileSync(
    process.execPath,
    [
      "node_modules/typescript/bin/tsc",
      "--noEmit",
      "--strict",
      "--target",
      "ESNext",
      "--module",
      "NodeNext",
      "smoke.ts",
    ],
    { cwd, stdio: "inherit" },
  );
  console.log("The installed contract passed the Node.js runtime and TypeScript checks.");
};

const verifyPack = (output?: string): void => {
  const cwd = mkdtempSync(path.join(tmpdir(), "better-judge-pack-"));
  try {
    const fromRepo = path.relative(repo, cwd);
    if (!path.isAbsolute(fromRepo) && fromRepo.split(path.sep)[0] !== "..") {
      throw new Error("The temporary package consumer must be outside the repository.");
    }
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- The local or CI toolchain supplies npm.
    const filename = execFileSync("npm", ["pack", "--ignore-scripts", "--pack-destination", cwd], {
      cwd: packageDir,
      encoding: "utf8",
    }).trim();
    const tarball = path.join(cwd, filename);
    assertArchiveLayout(tarball);
    verifyConsumer(cwd, tarball);
    if (output !== undefined) {
      copyFileSync(tarball, output);
    }
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
};

verifyPack(process.argv[2]);
