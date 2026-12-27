#!/usr/bin/env bash
# Packs only the sources that addons.mozilla.org needs to rebuild the Firefox extension.
# The pinned wasi-sdk archive goes along: Mozilla allows build downloads only from package managers.
set -euo pipefail

raw_output="${1:?Usage: pack-sources.sh <file.zip>}"
if [[ "$raw_output" != *.zip ]]; then
  echo "Output path must end with .zip: $raw_output" >&2
  exit 1
fi
if [[ -L "$raw_output" ]]; then
  echo "Refusing to overwrite a symlink: $raw_output" >&2
  exit 1
fi

raw_dir=$(dirname -- "$raw_output")
base=$(basename -- "$raw_output")
parent=$(realpath -m -- "$raw_dir")
output="$parent/$base"

repo_root=$(realpath "$(dirname "${BASH_SOURCE[0]}")/../../..")
cd "$repo_root"

if [[ "$output" == "$repo_root"/* ]]; then
  rel="${output#"$repo_root"/}"
  if [[ "$rel" == .git || "$rel" == .git/* || "$rel" == .cache || "$rel" == .cache/* ]]; then
    echo "Refusing to write inside repository internals: $rel" >&2
    exit 1
  fi
  if git ls-files --error-unmatch -- "$rel" >/dev/null 2>&1; then
    echo "Refusing to overwrite a tracked file: $rel" >&2
    exit 1
  fi
fi

# Verify the exact pinned wasi-sdk archive offline before building the archive.
if [[ -n "${WASI_SDK_CACHE:-}" ]]; then
  sysroot=$(bun packages/runner/bin/copy-assets.ts verify-sdk "$WASI_SDK_CACHE")
else
  sysroot=$(bun packages/runner/bin/copy-assets.ts verify-sdk)
fi

paths=(
  .bun-version
  LICENSE
  bun.lock
  bunfig.toml
  package.json
  tsconfig.base.json
  tsconfig.json
  apps/mock/package.json
  e2e/package.json
  packages/better-judge/package.json
  apps/extension/SOURCES.md
  apps/extension/manifest.ts
  apps/extension/package.json
  apps/extension/public
  apps/extension/scripts
  apps/extension/src
  apps/extension/tsconfig.json
  apps/extension/wxt.config.ts
  packages/runner/bin
)

for pkg in adapters app-shell auth contract provider-ejudge runner transport-ext ui; do
  paths+=(
    "packages/$pkg/package.json"
    "packages/$pkg/tsconfig.build.json"
    "packages/$pkg/src"
  )
done

for optional in NOTICE apps/extension/licenses; do
  if git cat-file -e "HEAD:$optional" 2>/dev/null; then
    paths+=("$optional")
  fi
done

mkdir -p -- "$parent"
tmp_dir=$(mktemp -d "$parent/.pack-sources.XXXXXX")
trap 'rm -rf -- "$tmp_dir"' EXIT
tmp_zip="$tmp_dir/sources.zip"

git archive --format=zip --output="$tmp_zip" HEAD -- "${paths[@]}"
if [[ "$sysroot" == .cache/wasi-sdk/* ]]; then
  zip -q -0 "$tmp_zip" "$sysroot"
else
  # Support a custom cache directory in tests while preserving the archive layout.
  mkdir -p -- "$tmp_dir/stage/.cache/wasi-sdk"
  cp -- "$sysroot" "$tmp_dir/stage/.cache/wasi-sdk/$(basename -- "$sysroot")"
  (cd "$tmp_dir/stage" && zip -q -0 "$tmp_zip" ".cache/wasi-sdk/$(basename -- "$sysroot")")
fi

size=$(stat -c %s "$tmp_zip")
if ((size > 200 * 1024 * 1024)); then
  echo "The store accepts at most 200 MB, the archive has $size bytes" >&2
  exit 1
fi

mv -f -- "$tmp_zip" "$output"
echo "$output: $size bytes"
