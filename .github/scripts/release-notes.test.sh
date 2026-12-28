#!/usr/bin/env bash
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/render-release-notes.sh"
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT

sha="cccccccccccccccccccccccccccccccccccccccc"
bash "$script" "0.2.0" "$sha" "$temp/notes.md"

for needle in \
  "Better Judge v0.2.0" \
  "better-judge-0.2.0-chrome.zip" \
  "better-judge-0.2.0-firefox.zip" \
  "better-judge-0.2.0-sources.zip" \
  "better-judge-0.2.0.tgz" \
  "better-judge-0.2.0.spdx.json" \
  "SHA256SUMS" \
  "chrome://extensions" \
  "не устанавливает неподписанный ZIP насовсем" \
  "gh attestation verify better-judge-0.2.0-chrome.zip -R iamnalinor/better-judge" \
  "--predicate-type https://spdx.dev/Document/v2.3"
do
  grep -Fq -- "$needle" "$temp/notes.md" || { echo "Missing expected text: $needle" >&2; exit 1; }
done

echo "Release notes policy: versioned files, Chrome install, Firefox unsigned warning and attestation commands present."
