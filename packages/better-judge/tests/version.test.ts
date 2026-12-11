import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "vitest";

// eslint-disable-next-line import-x/no-relative-packages -- The release command lives at the workspace root.
import { syncWorkspaceVersions, validateVersion } from "../../../scripts/version.ts";

test.each(["0.1.0-alpha.1", "1.2.3", "1.2.3-rc.2", "1.2.3-01a"])(
  "accepts exact SemVer %s",
  (version) => {
    expect(validateVersion(version)).toBe(version);
  },
);

test.each([
  "^1.2.3",
  "~1.2.3",
  "v1.2.3",
  "1.2",
  "01.2.3",
  "1.2.3-alpha.01",
  "1.2.3\n",
  "1.2.3+",
  "1.2.3-rc.2+build.007",
  "1.2.3+build.008",
  "9007199254740992.0.0",
  `1.2.3-${"a".repeat(251)}`,
])("rejects a noncanonical npm version %j", (version) => {
  expect(() => validateVersion(version)).toThrow("Expected an exact SemVer version");
});

const writeFixture = (root: string, file: string, contents: string): void => {
  const filename = path.join(root, file);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test paths are confined to the fixture directory.
  mkdirSync(path.dirname(filename), { recursive: true });
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test paths are confined to the fixture directory.
  writeFileSync(filename, contents);
};

const readFixture = (root: string, file: string): string =>
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test paths are confined to the fixture directory.
  readFileSync(path.join(root, file), "utf8");

test("synchronizes the published package and active internal workspaces", () => {
  const root = mkdtempSync(path.join(tmpdir(), "better-judge-version-"));
  const publishedPath = "packages/better-judge/package.json";
  const packagePaths = [
    publishedPath,
    "packages/contract/package.json",
    "apps/extension/package.json",
    "e2e/package.json",
  ];
  const excludedPath = "packages/provider-mock/package.json";
  const manifest = { version: "0.0.0", private: true, description: "Preserved" };

  try {
    writeFixture(
      root,
      "package.json",
      JSON.stringify({ workspaces: ["packages/*", "apps/*", "e2e"] }),
    );
    for (const path of [...packagePaths, excludedPath]) {
      writeFixture(root, path, JSON.stringify(manifest));
    }

    expect(() => {
      syncWorkspaceVersions(root, "^1.2.3");
    }).toThrow("Expected an exact SemVer version");
    expect(readFixture(root, publishedPath)).toBe(JSON.stringify(manifest));

    syncWorkspaceVersions(root, "0.1.0-alpha.1");

    for (const path of packagePaths) {
      expect(readFixture(root, path)).toBe(
        `${JSON.stringify({ ...manifest, version: "0.1.0-alpha.1" }, undefined, 2)}\n`,
      );
    }
    expect(readFixture(root, excludedPath)).toBe(JSON.stringify(manifest));
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});

test("rejects an unmatched workspace pattern before changing any versions", () => {
  const root = mkdtempSync(path.join(tmpdir(), "better-judge-version-"));
  const publishedPath = "packages/better-judge/package.json";
  const original = JSON.stringify({ version: "0.0.0" });

  try {
    writeFixture(root, "package.json", JSON.stringify({ workspaces: ["packages/*", "missing/*"] }));
    writeFixture(root, publishedPath, original);

    expect(() => {
      syncWorkspaceVersions(root, "1.2.3");
    }).toThrow("No workspace manifests matched missing/*/package.json");
    expect(readFixture(root, publishedPath)).toBe(original);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});
