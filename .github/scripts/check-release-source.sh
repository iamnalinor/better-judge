#!/usr/bin/env bash
set -euo pipefail

node --input-type=module - "$@" <<'JAVASCRIPT'
import { execFileSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

function readManifest(commit, path) {
  const contents = git("show", `${commit}:${path}`);
  try {
    const manifest = JSON.parse(contents);
    if (manifest && typeof manifest === "object" && !Array.isArray(manifest)) return manifest;
  } catch {
    // Report the file, since parser diagnostics can include its contents.
  }
  throw new Error(`Invalid package manifest JSON in ${path} at ${commit}`);
}

const [source, release] = process.argv.slice(2);
const commit = /^[0-9a-f]{40}$/u;
if (!source || !release || !commit.test(source) || !commit.test(release)) {
  throw new Error("Provide full source and release commit SHAs");
}
if (git("rev-parse", "HEAD") !== release || git("rev-parse", `${release}^1`) !== source) {
  throw new Error("The release must be checked out with its first parent as the expected source");
}
const manifest = "packages/better-judge/package.json";
const { version } = readManifest(release, manifest);
const exactVersion = /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*)?$/u;
if (typeof version !== "string" || !exactVersion.test(version)) {
  throw new Error("Expected an exact npm version in packages/better-judge/package.json");
}
const changes = git("diff", "--name-only", "--no-renames", source, release).split("\n");
if (!changes.includes(manifest)) {
  throw new Error("Release commit has no Better Judge version change");
}

for (const path of changes) {
  if (path === "bun.lock") {
    // bun generates JSONC. The only permitted changes are workspace version values.
    const normalize = (text) =>
      text.replace(/^(\s*"version": )"[^"\r\n]+",$/gmu, '$1"<version>",');
    if (
      normalize(git("show", `${source}:${path}`)) !== normalize(git("show", `${release}:${path}`))
    ) {
      throw new Error("Release commit changes frozen dependencies");
    }
    continue;
  }
  if (!/^(?:apps|packages)\/[\w-]+\/package\.json$|^e2e\/package\.json$/u.test(path)) {
    throw new Error(`Unexpected file in release commit: ${path}`);
  }
  const { version: previous, ...before } = readManifest(source, path);
  const { version: next, ...after } = readManifest(release, path);
  if (next !== version || next === previous || !isDeepStrictEqual(before, after)) {
    throw new Error(`Expected a version-only update in ${path}`);
  }
}
console.log(version);
JAVASCRIPT
