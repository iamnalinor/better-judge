#!/usr/bin/env bash
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/generate-sbom.sh"
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT

export SBOM_CREATED="2026-12-28T00:00:00Z"
printf '["@scope/alpha 1.2.3"]' > "$temp/libs"
printf '{"version":"0.2.0","dependencies":{"beta":"4.5.6"}}' > "$temp/packed"
sha="bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
sri="sha512-$(printf 'fixture-tarball' | openssl dgst -sha512 -binary | openssl base64 -A)"
cat > "$temp/bun.lock" <<EOF
{
  "lockfileVersion": 2,
  // comment in jsonc
  "packages": {
    "local-pkg": ["local-pkg@workspace:packages/local",],
    "@scope/alpha": ["@scope/alpha@1.2.3", "", {}, "$sri"],
    "beta": ["beta@4.5.6", "", {}, ""],
  },
}
EOF

bash "$script" "0.2.0" "$sha" "$temp/sbom-1.spdx.json" "$temp/bun.lock" "$temp/libs" "$temp/packed"
bash "$script" "0.2.0" "$sha" "$temp/sbom-2.spdx.json" "$temp/bun.lock" "$temp/libs" "$temp/packed"
cmp "$temp/sbom-1.spdx.json" "$temp/sbom-2.spdx.json"

validate() {
node --input-type=module - "$1" <<'JAVASCRIPT'
import { readFileSync } from "node:fs";
const doc = JSON.parse(readFileSync(process.argv[2], "utf8"));
if (doc.spdxVersion !== "SPDX-2.3" || doc.dataLicense !== "CC0-1.0") {
  throw new Error("Invalid SPDX header");
}
if (doc.packages.length !== 9) {
  throw new Error(`Expected 9 packages, got ${doc.packages.length}`);
}
const alpha = doc.packages.find((p) => p.name === "@scope/alpha");
if (!alpha || alpha.versionInfo !== "1.2.3") throw new Error("Missing @scope/alpha");
if (alpha.externalRefs[0].referenceLocator !== "pkg:npm/%40scope/alpha@1.2.3") {
  throw new Error(`Unexpected purl: ${alpha.externalRefs[0].referenceLocator}`);
}
if (!alpha.checksums || alpha.checksums[0].algorithm !== "SHA512" || alpha.checksums[0].checksumValue.length !== 128) {
  throw new Error("Missing SHA512 hex checksum");
}
const ids = new Set(doc.packages.map((p) => p.SPDXID));
if (ids.size !== doc.packages.length) throw new Error("Duplicate SPDXID");
if (doc.documentNamespace.includes("#") || doc.creationInfo.created !== process.env.SBOM_CREATED)
  throw new Error("Invalid namespace or creation time");
const sdk = doc.packages.find(p => p.name === "wasi-sysroot-33.0+m.tar.gz");
if (sdk.checksums[0].checksumValue !== "063bc1b56582b9923e08ac9b89e58789618d851763f01530b3ff20b9e5df0ca3")
  throw new Error("Incorrect SDK checksum");
for (const r of doc.relationships) {
  if (!ids.has(r.relatedSpdxElement) || !(ids.has(r.spdxElementId) || r.spdxElementId === doc.SPDXID))
    throw new Error("Broken SPDX reference");
}
function requireLink(kind, type, target) {
  if (!doc.relationships.some(r => r.spdxElementId === "SPDXRef-archive-" + kind &&
      r.relationshipType === type && r.relatedSpdxElement === target)) throw new Error("Missing " + kind + " link");
}
requireLink("sources", "CONTAINS", sdk.SPDXID);
for (const kind of ["chrome", "firefox"]) {
  requireLink(kind, "CONTAINS", "SPDXRef-wasi-cpp");
  requireLink(kind, "CONTAINS", alpha.SPDXID);
}
requireLink("npm", "DEPENDS_ON", doc.packages.find(p => p.name === "beta").SPDXID);
JAVASCRIPT
}
validate "$temp/sbom-1.spdx.json"
echo '{}' > "$temp/bad"
if validate "$temp/bad" 2>"$temp/err"; then exit 1; fi
grep -Fq 'Invalid SPDX header' "$temp/err"

printf '{"packages":{}}\n' > "$temp/empty.lock"
if bash "$script" "0.2.0" "$sha" "$temp/fail.spdx.json" "$temp/empty.lock" "$temp/libs" "$temp/packed" 2>"$temp/err"; then
  echo "Expected empty lockfile failure" >&2
  exit 1
fi
grep -Fq "Expected external dependencies" "$temp/err"
echo "SBOM policy: deterministic SPDX 2.3 JSON with PURLs and SHA-512 checksums generated; empty lockfile rejected."
