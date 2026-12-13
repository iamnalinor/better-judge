#!/usr/bin/env bash
set -euo pipefail

node --input-type=module - "$@" <<'JAVASCRIPT'
import { execFileSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";

function git(...args: string[]) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

const [source, release, version] = process.argv.slice(2);
const commit = /^[0-9a-f]{40}$/u;
if (!source || !release || !commit.test(source) || !commit.test(release)) {
  throw new Error("Provide full source and release commit SHAs");
}
if (git("rev-parse", "HEAD") !== release || git("rev-parse", `${release}^1`) !== source) {
  throw new Error("The release must be checked out with its first parent as the expected source");
}
const manifest = "packages/better-judge/package.json";
const changes = git("diff", "--name-only", "--no-renames", source, release).split("\n");
if (!changes.includes(manifest)) {
  throw new Error("Release commit has no Better Judge version change");
}

for (const path of changes) {
  if (path === "bun.lock") {
    // bun generates JSONC. The only permitted changes are workspace version values.
    const normalize = (text: string) =>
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
  const { version: previous, ...before } = JSON.parse(git("show", `${source}:${path}`));
  const { version: next, ...after } = JSON.parse(git("show", `${release}:${path}`));
  if (next !== version || next === previous || !isDeepStrictEqual(before, after)) {
    throw new Error(`Expected a version-only update in ${path}`);
  }
}
JAVASCRIPT
