#!/usr/bin/env bash
set -euo pipefail

version="${1:?version required}"
release_sha="${2:?release SHA required}"
output_path="${3:?output path required}"
lockfile="${4:-bun.lock}"

[[ "$release_sha" =~ ^[0-9a-f]{40}$ ]] || { echo "Invalid release SHA" >&2; exit 1; }

VERSION="$version" RELEASE_SHA="$release_sha" OUTPUT_PATH="$output_path" LOCKFILE="$lockfile" \
LIBRARIES="${5:?extension library inventory required}" PACKED="${6:?packed manifest required}" \
SDK="$(dirname "$0")/../../packages/runner/bin/wasi-sdk.json" \
node --input-type=module <<'JAVASCRIPT'
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const version = process.env.VERSION;
const releaseSha = process.env.RELEASE_SHA;
const outputPath = process.env.OUTPUT_PATH;
const lockPath = process.env.LOCKFILE;

function stripJsonc(text) {
  let out = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
      out += "\n";
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i += 1;
      i += 1;
      continue;
    }
    out += ch;
  }
  return out.replaceAll(/,(\s*[}\]])/gu, "$1");
}

function spdxId(prefix, key) {
  const safe = key.replaceAll(/[^A-Za-z0-9.-]/gu, "-").replaceAll(/-+/gu, "-").replaceAll(/^-|-$/gu, "");
  const hash = createHash("sha256").update(key).digest("hex").slice(0, 10);
  return `SPDXRef-${prefix}-${safe.slice(0, 40)}-${hash}`;
}

function splitNameVersion(spec) {
  const at = spec.lastIndexOf("@");
  if (at <= 0) return { name: spec, version: "" };
  return { name: spec.slice(0, at), version: spec.slice(at + 1) };
}

function sriToSha512Hex(sri) {
  if (typeof sri !== "string" || !sri.startsWith("sha512-")) return undefined;
  const buf = Buffer.from(sri.slice("sha512-".length), "base64");
  return buf.length === 64 ? buf.toString("hex") : undefined;
}

function npmPurl(name, ver) {
  const encoded = name.startsWith("@") ? name.replace("@", "%40") : name;
  return `pkg:npm/${encoded}@${encodeURIComponent(ver)}`;
}

const rawLock = readFileSync(lockPath, "utf8");
const lock = JSON.parse(stripJsonc(rawLock));
if (!lock || typeof lock !== "object" || !lock.packages || typeof lock.packages !== "object") {
  throw new Error(`Invalid bun.lock structure in ${lockPath}`);
}

const rootId = "SPDXRef-Package-better-judge";
const packages = [
  {
    SPDXID: rootId,
    name: "better-judge",
    versionInfo: version,
    downloadLocation: `https://github.com/iamnalinor/better-judge/tree/${releaseSha}`,
    filesAnalyzed: false,
    licenseDeclared: "NOASSERTION",
    licenseConcluded: "NOASSERTION",
    supplier: "Organization: iamnalinor",
    externalRefs: [
      {
        referenceCategory: "PACKAGE-MANAGER",
        referenceType: "purl",
        referenceLocator: `pkg:github/iamnalinor/better-judge@${encodeURIComponent(version)}`,
      },
    ],
  },
];

const relationships = [
  {
    spdxElementId: "SPDXRef-DOCUMENT",
    relationshipType: "DESCRIBES",
    relatedSpdxElement: rootId,
  },
];

const seen = new Map();
const entries = Object.entries(lock.packages).sort(([a], [b]) => a.localeCompare(b));
for (const [key, tuple] of entries) {
  if (!Array.isArray(tuple) || typeof tuple[0] !== "string") continue;
  const spec = tuple[0];
  if (spec.includes("@workspace:")) continue;
  const { name, version: pkgVersion } = splitNameVersion(spec);
  if (!name || !pkgVersion) continue;
  const dedupeKey = `${name}@${pkgVersion}`;
  if (seen.has(dedupeKey)) continue;
  const id = spdxId("npm", dedupeKey);
  seen.set(dedupeKey, id);
  const sha512 = sriToSha512Hex(tuple[3]);
  const pkg = {
    SPDXID: id,
    name,
    versionInfo: pkgVersion,
    downloadLocation: "NOASSERTION",
    filesAnalyzed: false,
    licenseDeclared: "NOASSERTION",
    licenseConcluded: "NOASSERTION",
    ...(sha512 !== undefined && {
      checksums: [{ algorithm: "SHA512", checksumValue: sha512 }],
    }),
    externalRefs: [
      {
        referenceCategory: "PACKAGE-MANAGER",
        referenceType: "purl",
        referenceLocator: npmPurl(name, pkgVersion),
      },
    ],
  };
  packages.push(pkg);
  relationships.push({
    spdxElementId: id,
    relationshipType: "BUILD_DEPENDENCY_OF",
    relatedSpdxElement: rootId,
    comment: "Workspace lockfile inventory, including test tools and platform alternatives.",
  });
}

if (packages.length < 2) {
  throw new Error(`Expected external dependencies in ${lockPath}`);
}

const sdk = JSON.parse(readFileSync(process.env.SDK));
if (!/^[a-f0-9]{64}$/u.test(sdk.sha256)) throw new Error("Invalid sysroot digest");
function component(id, name, fields) {
  packages.push({
    SPDXID: id, name, filesAnalyzed: false, licenseDeclared: "NOASSERTION",
    licenseConcluded: "NOASSERTION", downloadLocation: "NOASSERTION", ...fields,
  });
  return id;
}
function link(spdxElementId, relationshipType, relatedSpdxElement) {
  if (!relatedSpdxElement) throw new Error("Unresolved component for " + spdxElementId);
  relationships.push({spdxElementId, relationshipType, relatedSpdxElement});
}
const sysroot = component("SPDXRef-wasi-sysroot", sdk.archive, {
  versionInfo: sdk.tag,
  downloadLocation: `https://github.com/WebAssembly/wasi-sdk/releases/download/${sdk.tag}/${encodeURIComponent(sdk.archive)}`,
  checksums: [{algorithm: "SHA256", checksumValue: sdk.sha256}],
});
const runtime = component("SPDXRef-wasi-cpp", "WASI C++ headers and runtime (wasm32-wasip1/eh)", {versionInfo: sdk.tag});
link(runtime, "GENERATED_FROM", sysroot);
const libraries = JSON.parse(readFileSync(process.env.LIBRARIES));
const packed = JSON.parse(readFileSync(process.env.PACKED));
if (packed.version !== version || !libraries.length) throw new Error("Invalid archive inventory");
for (const kind of ["chrome", "firefox", "sources", "npm"]) {
  const name = `better-judge-${version}` + (kind === "npm" ? ".tgz" : `-${kind}.zip`);
  const id = component("SPDXRef-archive-" + kind, name, {versionInfo: version});
  link("SPDXRef-DOCUMENT", "DESCRIBES", id);
  link(id, "GENERATED_FROM", rootId);
  if (kind === "sources") {
    link(id, "CONTAINS", sysroot);
  } else if (kind === "npm") {
    link(id, "DEPENDS_ON", sysroot);
    for (const [dep, ver] of Object.entries(packed.dependencies)) {
      link(id, "DEPENDS_ON", seen.get(dep + "@" + ver));
    }
  } else {
    link(id, "CONTAINS", runtime);
    for (const library of libraries) {
      if (library.startsWith("@better-judge/")) continue;
      link(id, "CONTAINS", seen.get(library.replace(" ", "@")));
    }
  }
}

const created = process.env.SBOM_CREATED ?? new Date().toISOString().slice(0, 19) + "Z";
if (new Date(created).toISOString() !== created.replace("Z", ".000Z")) throw new Error("Invalid creation time");
const sbom = {
  spdxVersion: "SPDX-2.3",
  dataLicense: "CC0-1.0",
  SPDXID: "SPDXRef-DOCUMENT",
  name: `better-judge-${version}`,
  documentNamespace: `https://github.com/iamnalinor/better-judge/releases/tag/v${version}/sbom/${releaseSha}/${created}`,
  creationInfo: {
    created,
    creators: ["Tool: better-judge-generate-sbom"],
  },
  packages,
  relationships,
};

writeFileSync(outputPath, `${JSON.stringify(sbom, null, 2)}\n`, "utf8");
console.log(`Generated SPDX 2.3 SBOM with ${packages.length} packages at ${outputPath}`);
JAVASCRIPT
