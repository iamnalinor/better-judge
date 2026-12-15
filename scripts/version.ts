import { execFileSync } from "node:child_process";
import {
  existsSync,
  globSync,
  mkdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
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

const readManifest = (
  path: string,
  contents = readFileSync(path, "utf8"),
): Record<string, unknown> => {
  const value: unknown = JSON.parse(contents);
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

const workspaceFiles = (root: string): string[] => {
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
  return [...paths].map((relative) => path.join(root, relative));
};

const refreshLockfile = (cwd: string): void => {
  // Bun's frozen install can accept stale versions in workspace records.
  execFileSync(process.execPath, ["install", "--lockfile-only", "--ignore-scripts"], {
    cwd,
    stdio: "inherit",
  });
};

const restore = (originals: ReadonlyMap<string, string | undefined>, cause: unknown): never => {
  const failures: unknown[] = [];
  for (const [file, contents] of originals) {
    try {
      if (contents === undefined) {
        rmSync(file, { force: true });
      } else if (!existsSync(file) || readFileSync(file, "utf8") !== contents) {
        writeFileSync(file, contents);
      }
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw new AggregateError([cause, ...failures], "Version update and rollback failed.");
  }
  throw cause;
};

const updateFiles = (root: string, version: string, refresh: (cwd: string) => void): void => {
  const changes = workspaceFiles(root).map((file) => {
    const original = readFileSync(file, "utf8");
    const manifest = readManifest(file, original);
    const updated =
      manifest["version"] === version
        ? original
        : `${JSON.stringify({ ...manifest, version }, undefined, 2)}\n`;
    return { file, original, updated };
  });
  const lockfile = path.join(root, "bun.lock");
  const lock = existsSync(lockfile) ? readFileSync(lockfile, "utf8") : undefined;
  const originals = new Map<string, string | undefined>();
  try {
    for (const { file, original, updated } of changes) {
      if (updated === original) {
        continue;
      }
      originals.set(file, original);
      writeFileSync(file, updated);
    }
    originals.set(lockfile, lock);
    refresh(root);
  } catch (error) {
    restore(originals, error);
  }
};

export const syncWorkspaceVersions = (
  root: string,
  version: string,
  refresh: (cwd: string) => void = refreshLockfile,
): void => {
  validateVersion(version);
  const lock = path.join(root, ".cache", "version.lock");
  mkdirSync(path.dirname(lock), { recursive: true });
  // Exclusive creation happens before reading any workspace, including the root.
  mkdirSync(lock);
  try {
    updateFiles(root, version, refresh);
  } finally {
    rmdirSync(lock);
  }
};

if (import.meta.main) {
  const [version, ...extra] = process.argv.slice(2);
  if (version === undefined || extra.length > 0) {
    throw new Error("Usage: bun run version <exact-semver>");
  }
  if (!Object.hasOwn(process.versions, "bun")) {
    throw new Error("Run the version command with Bun: bun run version <exact-semver>.");
  }
  const cwd = fileURLToPath(new URL("..", import.meta.url));
  syncWorkspaceVersions(cwd, version);
}
