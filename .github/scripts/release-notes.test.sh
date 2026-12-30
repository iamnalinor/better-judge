#!/usr/bin/env bash
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/render-release-notes.sh"
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT

sha="cccccccccccccccccccccccccccccccccccccccc"
bash "$script" "0.2.0" "$sha" "$temp/notes.md"

for needle in \
  "Better Judge v0.2.0" \
  "Что нового для участника" \
  "(await clars.list()).messages" \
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

if bash "$script" "9.9.9" "$sha" "$temp/missing.md" 2>/dev/null; then
  echo "Expected render-release-notes.sh to fail when changelog section is missing" >&2
  exit 1
fi

cat > "$temp/CHANGELOG.md" <<'EOF'
# Changelog

## v0.3.0

- Новая функция 0.3.0

## v0.2.0

- Старое описание 0.2.0
EOF

bash "$script" "0.3.0" "$sha" "$temp/custom.md" "$temp/CHANGELOG.md"
grep -Fq -- "Новая функция 0.3.0" "$temp/custom.md" || { echo "Missing custom 0.3.0 section" >&2; exit 1; }
if grep -Fq -- "Старое описание 0.2.0" "$temp/custom.md"; then
  echo "Unexpectedly included older 0.2.0 section in 0.3.0 release notes" >&2
  exit 1
fi

echo "Release notes policy: versioned changelog extraction, missing-version guard, Chrome install, Firefox unsigned warning and attestation commands present."
