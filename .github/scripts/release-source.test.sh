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
printf 'initial code\n' > app.ts
mkdir -p apps/extension
cp "$manifest" apps/extension/package.json
git add apps/extension/package.json "$manifest" app.ts
git commit -qm source
source="$(git rev-parse HEAD)"

release() {
  git reset -q --hard "$source"
  printf '%s\n' "$1" > "$manifest"
  if [[ "${2-}" != "" ]]; then
    printf '%s\n' "$2" > app.ts
  fi
  cp "$manifest" apps/extension/package.json
  git commit -qam release
  bash "$checker" --changed-from "$source" "$(git rev-parse HEAD)"
}

for version in 0.1.1 2.3.4 3.2.1-rc.2; do
  actual="$(release "{\"name\":\"@iamnalinor/better-judge\",\"version\":\"$version\"}")"
  [[ "$actual" == "$version" ]]
done

# Commits that change both code and the package version are accepted.
actual="$(release '{"name":"@iamnalinor/better-judge","version":"0.2.0"}' 'updated code')"
[[ "$actual" == "0.2.0" ]]

# Manual dispatch validates HEAD without requiring a version diff against HEAD^1.
actual="$(bash "$checker" "$(git rev-parse HEAD)")"
[[ "$actual" == "0.2.0" ]]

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
reject 'Invalid package manifest JSON' release '{"version":'
reject 'no Better Judge version change' release '{"name":"@iamnalinor/better-judge","version":"0.0.7","description":"same version"}'
reject 'first parent' bash "$checker" --changed-from "$(git rev-parse HEAD)" "$(git rev-parse HEAD)"
bash "$checker" --changed-from "$source" "$(git rev-parse HEAD)" && exit 1 || [[ $? == 3 ]]
echo '{"version":"1.0.0"}' > apps/extension/package.json
git commit -qam mismatch
reject 'does not match' bash "$checker" "$(git rev-parse HEAD)"
git rm -q apps/extension/package.json
git commit -qm missing
reject 'apps/extension/package.json' bash "$checker" "$(git rev-parse HEAD)"
echo "Release source policy: version bumps (with or without code changes) accepted; invalid versions and unchanged versions rejected."
