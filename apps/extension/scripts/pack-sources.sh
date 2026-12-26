#!/usr/bin/env bash
# Packs the sources that addons.mozilla.org needs to rebuild the Firefox extension.
# The wasi-sdk archive goes along: Mozilla allows build downloads only from package managers.
set -euo pipefail

output=$(realpath -m "${1:?Usage: pack-sources.sh <file.zip>}")
cd "$(dirname "${BASH_SOURCE[0]}")/../../.."

shopt -s nullglob
sysroot=(.cache/wasi-sdk/*.tar.gz)
if [[ ${#sysroot[@]} -ne 1 ]]; then
  echo "Expected one archive in .cache/wasi-sdk, found ${#sysroot[@]}. Run: bun run --cwd apps/extension assets" >&2
  exit 1
fi

rm -f -- "$output"
git archive --format=zip --output="$output" HEAD
zip -q -0 "$output" "${sysroot[0]}"

size=$(stat -c %s "$output")
if ((size > 200 * 1024 * 1024)); then
  echo "The store accepts at most 200 MB, the archive has $size bytes" >&2
  exit 1
fi
echo "$output: $size bytes"
