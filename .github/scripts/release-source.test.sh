#!/usr/bin/env bash
set -euo pipefail

checker="$(cd "$(dirname "$0")" && pwd)/check-release-source.sh"
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
cd "$temp"
git init -q
git config user.name "Release fixture"
git config user.email "fixture@example.test"
git config commit.gpgsign false
manifest=packages/better-judge/package.json
mkdir -p "$(dirname "$manifest")"
printf '{"name":"@iamnalinor/better-judge","version":"0.0.7"}\n' > "$manifest"
printf 'lock contents\n' > bun.lock
git add "$manifest" bun.lock
git commit -qm source
source="$(git rev-parse HEAD)"

release() {
  git reset -q --hard "$source"
  printf '%s\n' "$1" > "$manifest"
  git commit -qam release
  bash "$checker" "$source" "$(git rev-parse HEAD)"
}

for version in 0.1.1 2.3.4 3.2.1-rc.2; do
  actual="$(release "{\"name\":\"@iamnalinor/better-judge\",\"version\":\"$version\"}")"
  [[ "$actual" == "$version" ]]
done

reject() {
  local error="$1"
  shift
  if ("$@") >"$temp/output" 2>"$temp/error"; then
    echo "Expected failure: $error" >&2
    exit 1
  fi
  [[ ! -s "$temp/output" ]]
  grep -Fq "$error" "$temp/error"
}

for version in '^2.3.4' '02.3.4' '2.3.4-rc.02' '2.3.4\nversion=next'; do
  reject 'Expected an exact npm version' release "{\"name\":\"@iamnalinor/better-judge\",\"version\":\"$version\"}"
done
reject 'Expected a version-only update' release '{"name":"foreign","version":"2.3.4"}'
reject 'Invalid package manifest JSON' release '{"version":'
reject 'first parent' bash "$checker" "$(git rev-parse HEAD)" "$(git rev-parse HEAD)"
git reset -q --hard "$source"
printf '{"name":"@iamnalinor/better-judge","version":"2.3.4"}\n' > "$manifest"
printf 'changed dependency\n' > bun.lock
git commit -qam 'release with lockfile mutation'
reject 'changes frozen dependencies' bash "$checker" "$source" "$(git rev-parse HEAD)"
echo "Release source policy: exact versions accepted, invalid versions and wrong source rejected."
