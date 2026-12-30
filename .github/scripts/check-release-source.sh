#!/usr/bin/env bash
set -euo pipefail

node --input-type=module - "$@" <<'JAVASCRIPT'
import { execFileSync } from "node:child_process";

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

const args = process.argv.slice(2);
const requireChange = args[0] === "--changed-from";
const source = requireChange ? args[1] : undefined;
const release = requireChange ? args[2] : args[0];

const commit = /^[0-9a-f]{40}$/u;
if (!release || !commit.test(release) || (requireChange && (!source || !commit.test(source)))) {
  throw new Error("Provide full commit SHAs");
}
if (git("rev-parse", "HEAD") !== release) {
  throw new Error("The release commit must be checked out at HEAD");
}

const manifest = "packages/better-judge/package.json";
const { version } = readManifest(release, manifest);
const exactVersion =
  /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*)?$/u;
if (typeof version !== "string" || !exactVersion.test(version)) {
  throw new Error("Expected an exact npm version in packages/better-judge/package.json");
}

const extensionManifest = "apps/extension/package.json";
const { version: extensionVersion } = readManifest(release, extensionManifest);
if (extensionVersion !== version) {
  throw new Error("Extension version does not match package version");
}

if (requireChange) {
  if (git("rev-parse", `${release}^1`) !== source) {
    throw new Error("The release must be checked out with its first parent as the expected source");
  }
  const { version: previous } = readManifest(source, manifest);
  if (typeof previous !== "string" || !exactVersion.test(previous)) throw new Error("Invalid previous version");
  if (version === previous) {
    console.error("Release commit has no Better Judge version change");
    process.exit(3);
  }
}

console.log(version);
JAVASCRIPT
