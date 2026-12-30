#!/usr/bin/env bash
set -euo pipefail

mode="${1:?mode required}"
: "${PACKAGE:?package required}" "${VERSION:?version required}" "${REGISTRY:?registry required}"
export VERSION

view() {
  npm view "$@" --prefer-online --registry "$REGISTRY"
}

view_pkg_field() {
  local field="$1"
  local out
  out="$(view "$PACKAGE" "$field" --json)"
  if [[ -z "$out" ]]; then
    out="$(view "$PACKAGE@next" "$field" --json)"
  fi
  printf '%s' "$out"
}

if [[ "$mode" == status ]]; then
  # Read the package's complete version list. A failed lookup is not proof of absence.
  view_pkg_field versions | node -e '
    const versions = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
    const list = typeof versions === "string" ? [versions] : versions;
    if (!Array.isArray(list) || list.length === 0 || !list.every(v => typeof v === "string"))
      throw new Error("Missing registry version list");
    console.log(list.includes(process.env.VERSION));
  '
  exit
fi
[[ "$mode" == finish ]] || { echo "Unknown release registry operation" >&2; exit 1; }

archive="${2:?archive required}"
integrity="${3:?integrity required}"
release="${4:?release commit required}"
published="${5:?version status required}"
verifier="$(dirname "$0")/verify-release-archive.sh"

# For a retry, require the original release's attestation before accepting registry bytes.
bash "$verifier" "$archive" "$integrity" "$release"
before="$(view_pkg_field dist-tags)"
case "$published" in
  true) echo "Version $VERSION already exists. Verifying registry readback." ;;
  false)
    current="$(git ls-remote origin refs/heads/main | cut -f1)"
    [[ "$current" == "$release" ]] || { echo "main advanced before npm publication" >&2; exit 1; }
    npm publish "$archive" --ignore-scripts --tag next --registry "$REGISTRY"
    ;;
  *) echo "Invalid registry version status" >&2; exit 1 ;;
esac
after="$(view_pkg_field dist-tags)"
BEFORE="$before" AFTER="$after" node -e '
  const before = JSON.parse(process.env.BEFORE);
  const after = JSON.parse(process.env.AFTER);
  if (before.latest !== after.latest || after.next !== process.env.VERSION)
    throw new Error("Registry dist-tags do not match the release policy");
'

actual="$(view "$PACKAGE@$VERSION" dist.integrity)"
[[ "$actual" == "$integrity" ]] ||
  { echo "::error::Registry dist.integrity SHA-512 mismatch"; exit 1; }

download="$(mktemp -d)"
trap 'rm -rf "$download"' EXIT
name="$(npm pack "$PACKAGE@$VERSION" --ignore-scripts --prefer-online --cache "$download/cache" --pack-destination "$download" --registry "$REGISTRY")"
bash "$verifier" "$download/$name" "$integrity" "$release"
cmp "$archive" "$download/$name"
