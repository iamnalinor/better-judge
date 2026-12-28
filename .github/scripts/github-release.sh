#!/usr/bin/env bash
set -euo pipefail

version="${1:?version required}"
release_sha="${2:?release SHA required}"
bundle_dir="${3:?bundle directory required}"
notes_file="${4:?notes file required}"
repo="${GITHUB_REPOSITORY:-iamnalinor/better-judge}"
tag="v${version}"

[[ "$release_sha" =~ ^[0-9a-f]{40}$ ]] || { echo "Invalid release SHA" >&2; exit 1; }
[[ -d "$bundle_dir" ]] || { echo "Missing bundle directory: $bundle_dir" >&2; exit 1; }
[[ -f "$notes_file" ]] || { echo "Missing notes file: $notes_file" >&2; exit 1; }

all_files=(
  "better-judge-${version}-chrome.zip"
  "better-judge-${version}-firefox.zip"
  "better-judge-${version}-sources.zip"
  "better-judge-${version}.tgz"
  "better-judge-${version}.spdx.json"
  "SHA256SUMS"
)
archive_files=(
  "better-judge-${version}-chrome.zip"
  "better-judge-${version}-firefox.zip"
  "better-judge-${version}-sources.zip"
  "better-judge-${version}.tgz"
)

for name in "${all_files[@]}"; do
  [[ -f "$bundle_dir/$name" ]] || { echo "Missing release file: $name" >&2; exit 1; }
done
(cd "$bundle_dir" && sha256sum -c SHA256SUMS >/dev/null)

verify_file_attestation() {
  local file="$1"
  local predicate="${2:-}"
  local args=(
    attestation verify "$file"
    --repo "$repo"
    --signer-workflow "$repo/.github/workflows/publish.yml"
    --source-ref refs/heads/main
    --source-digest "$release_sha"
    --signer-digest "$release_sha"
    --deny-self-hosted-runners
  )
  if [[ -n "$predicate" ]]; then
    args+=(--predicate-type "$predicate")
  fi
  local log
  log="$(mktemp)"
  if gh "${args[@]}" >"$log" 2>&1; then
    rm -f "$log"
    return 0
  fi
  local status
  status="$(sed -nE 's/.*HTTP ([1-5][0-9]{2})([^0-9]|$).*/HTTP \1/p' "$log" | tail -n 1)"
  rm -f "$log"
  echo "Attestation verification failed for $(basename "$file") (${predicate:-provenance}): ${status:-policy mismatch}" >&2
  exit 1
}

verify_attestations() {
  local dir="$1" name
  for name in "${all_files[@]}"; do
    verify_file_attestation "$dir/$name"
  done
  for name in "${archive_files[@]}"; do
    verify_file_attestation "$dir/$name" "https://spdx.dev/Document/v2.3"
  done
}

temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
mode="${5:-publish}"
[[ "$mode" == publish || "$mode" == preflight ]] || exit 1

check_tag() {
  local refs actual
  refs="$(git ls-remote origin "refs/tags/$tag" "refs/tags/$tag^{}")"
  if [[ -z "$refs" && "$1" != published ]]; then return; fi
  actual="$(awk '/\^\{\}$/ { peeled=$1; next } { direct=$1 } END { print peeled ? peeled : direct }' <<<"$refs")"
  [[ "$actual" == "$release_sha" ]] ||
    { echo "Tag $tag points to ${actual:-nothing}, expected $release_sha" >&2; exit 1; }
}

inspect_release() {
  local required="$1"
  gh api "repos/$repo/releases?per_page=100" --paginate \
    --jq '.[] | {id, tag_name, draft, target_commitish, body, author: .author.login} | @json' > "$temp/releases"
  node --input-type=module - "$temp" "$tag" "$release_sha" "$notes_file" <<'JS' > "$temp/state"
import { readFileSync } from "node:fs";
const [dir, tag, sha, notes] = process.argv.slice(2);
const matches = readFileSync(dir + "/releases", "utf8").split("\n").filter(Boolean)
  .map(line => JSON.parse(line)).filter(r => r.tag_name === tag);
if (!matches.length) {
  console.log("missing 0");
} else {
  const [r] = matches;
  if (matches.length !== 1 || !Number.isSafeInteger(r.id) || typeof r.draft !== "boolean")
    throw new Error("Ambiguous release " + tag);
  if (r.draft && r.author !== "github-actions[bot]") throw new Error("Unrecognized draft author for " + tag);
  if (r.draft && r.target_commitish !== sha) throw new Error("Draft target mismatch for " + tag);
  const normalize = s => s.replaceAll("\r\n", "\n").trimEnd();
  if (r.draft && normalize(r.body ?? "") !== normalize(readFileSync(notes, "utf8")))
    throw new Error("Draft notes mismatch for " + tag);
  console.log(r.draft ? "draft" : "published", r.id);
}
JS
  read -r state id < "$temp/state"
  check_tag "$state"
  : > "$temp/assets"
  if [[ "$state" == missing ]]; then
    [[ "$required" == partial ]] || { echo "Release disappeared" >&2; exit 1; }
    return
  fi
  gh api "repos/$repo/releases/$id/assets?per_page=100" --paginate --slurp > "$temp/list"
  node --input-type=module - "$temp" "$bundle_dir" "$state" "$required" "${all_files[@]}" <<'JS' > "$temp/assets"
import { readFileSync, statSync } from "node:fs";
const [dir, bundle, state, required, ...names] = process.argv.slice(2);
const assets = JSON.parse(readFileSync(dir + "/list")).flat();
const pending = new Set(names);
const partial = state === "draft" && required === "partial";
for (const {name, id, state: status, size} of assets) {
  if (!pending.delete(name) || !Number.isSafeInteger(id)) throw new Error("Unexpected or duplicate asset: " + name);
  if (partial && status === "starter" && size === 0) {
    console.log(name, "starter", id);
    continue;
  }
  if (status !== "uploaded" || size !== statSync(bundle + "/" + name).size)
    throw new Error("Asset state or size mismatch: " + name);
  console.log(name, "uploaded", id);
}
for (const name of pending) {
  if (!partial) throw new Error("Missing asset: " + name);
  console.log(name, "missing", 0);
}
JS
  sort -o "$temp/assets" "$temp/assets"
}

compare_assets() {
  local name status asset
  while read -r name status asset; do
    [[ "$status" == uploaded ]] || continue
    gh api "repos/$repo/releases/assets/$asset" -H "Accept: application/octet-stream" > "$temp/$name"
    cmp "$bundle_dir/$name" "$temp/$name" || { echo "Downloaded file mismatch: $name" >&2; exit 1; }
  done < "$temp/assets"
}

if [[ "$mode" == preflight ]]; then
  verify_attestations "$bundle_dir"
  inspect_release partial
  compare_assets
  exit 0
fi

inspect_release partial
if [[ "$state" == missing ]]; then
  gh release create "$tag" --repo "$repo" --draft --target "$release_sha" \
    --title "Better Judge $tag" --notes-file "$notes_file"
  inspect_release partial
  [[ "$state" == draft ]] || exit 1
fi
if [[ "$state" == draft ]]; then
  draft_id="$id"
  compare_assets
  while read -r name status asset; do
    [[ "$status" != uploaded ]] || continue
    if [[ "$status" == starter ]]; then
      # An interrupted upload may have completed while earlier files were being compared.
      gh api "repos/$repo/releases/assets/$asset" | node -e '
        const a = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
        if (String(a.id) !== process.argv[1] || a.name !== process.argv[2] ||
            a.state !== "starter" || a.size !== 0 || a.uploader?.login !== "github-actions[bot]")
          throw new Error("Refusing to delete unconfirmed starter " + process.argv[2]);
      ' "$asset" "$name"
      gh api "repos/$repo/releases/assets/$asset" -X DELETE
    fi
    gh release upload "$tag" "$bundle_dir/$name" --repo "$repo"
  done < "$temp/assets"
  inspect_release complete
  [[ "$state" == draft && "$id" == "$draft_id" ]] || exit 1
fi
cp "$temp/assets" "$temp/verified"
compare_assets
(cd "$temp" && sha256sum -c SHA256SUMS >/dev/null)
verify_attestations "$temp"
if [[ "$state" == draft ]]; then
  inspect_release complete
  [[ "$state" == draft && "$id" == "$draft_id" ]] || exit 1
  cmp "$temp/verified" "$temp/assets"
  gh api "repos/$repo/releases/$id" -X PATCH -F draft=false >/dev/null
  check_tag published
  inspect_release complete
  [[ "$state" == published && "$id" == "$draft_id" ]] || exit 1
  cmp "$temp/verified" "$temp/assets"
fi
echo "Verified GitHub Release $tag"
