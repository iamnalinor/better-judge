import { execFileSync } from "node:child_process";
import { globSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const VERSION_NUMBER = /^(?:0|[1-9]\d*)$/u;
const IDENTIFIER = /^[\dA-Za-z-]+$/u;
const NUMERIC_IDENTIFIER_WITH_LEADING_ZERO = /^0\d+$/u;

const isValidPrerelease = (part: string): boolean =>
  IDENTIFIER.test(part) && !NUMERIC_IDENTIFIER_WITH_LEADING_ZERO.test(part);

export const validateVersion = (version: string): string => {
  const [core = "", ...suffix] = version.split("-");
  const coreParts = core.split(".");
  // npm drops build metadata and limits versions to 256 characters and safe core integers.
  if (
    version.length > 256 ||
    coreParts.length !== 3 ||
    coreParts.some((part) => !VERSION_NUMBER.test(part) || !Number.isSafeInteger(Number(part))) ||
    (suffix.length > 0 &&
      suffix
        .join("-")
        .split(".")
        .some((part) => !isValidPrerelease(part)))
  ) {
    throw new Error(
      `Expected an exact SemVer version without build metadata, received ${JSON.stringify(version)}.`,
    );
  }
  return version;
};

const isManifest = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const readManifest = (path: string): Record<string, unknown> => {
  const value: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isManifest(value)) {
    throw new Error(`Expected an object in ${path}.`);
  }
  return value;
};

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((part) => typeof part === "string");

const workspacePatterns = (root: string): string[] => {
  const { workspaces } = readManifest(path.join(root, "package.json"));
  if (!isStringArray(workspaces)) {
    throw new Error("Expected workspace paths in the root package.json.");
  }
  return workspaces.map((path) => `${path}/package.json`);
};

export const syncWorkspaceVersions = (root: string, version: string): void => {
  validateVersion(version);
  const paths = new Set(
    workspacePatterns(root).flatMap((pattern) => {
      const matches = globSync(pattern, { cwd: root });
      if (matches.length === 0) {
        throw new Error(`No workspace manifests matched ${pattern}.`);
      }
      return matches;
    }),
  );
  paths.delete(path.join("packages", "provider-mock", "package.json"));
  const manifests = [...paths].map((relativePath) => {
    const file = path.join(root, relativePath);
    return { file, manifest: readManifest(file) };
  });
  for (const { file, manifest } of manifests) {
    if (manifest["version"] !== version) {
      writeFileSync(file, `${JSON.stringify({ ...manifest, version }, undefined, 2)}\n`);
    }
  }
};

if (import.meta.main) {
  const [version, ...extra] = process.argv.slice(2);
  if (version === undefined || extra.length > 0) {
    throw new Error("Usage: bun run version <exact-semver>");
  }
  if (process.versions["bun"] === undefined) {
    throw new Error("Run the version command with Bun: bun run version <exact-semver>.");
  }
  const cwd = fileURLToPath(new URL("..", import.meta.url));
  syncWorkspaceVersions(cwd, version);
  // Bun's frozen install can accept stale versions in workspace records.
  // Runs under Bun, so the executable is Bun itself.
  execFileSync(process.execPath, ["install", "--lockfile-only", "--ignore-scripts"], {
    cwd,
    stdio: "inherit",
  });
}
