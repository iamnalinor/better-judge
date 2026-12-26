import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";

const RELEASE = path.join(import.meta.dirname, "../dist");
const TEXT_FILE = /\.(?:css|html|js|json|mjs|svg)$/u;

/** Tested against text with the scheme cut off, so `https://host` and `//host` look the same. */
const REMOTE_CODE: readonly (readonly [string, RegExp])[] = [
  ["remote script, style or frame", /<(?:iframe|link|script)\s[^>]*(?:href|src)=["']?\/\//iu],
  ["remote dynamic import", /\bimport\s*\(\s*["'`]\/\//u],
  ["remote import", /\b(?:from|import)\s*["']\/\//u],
  ["remote importScripts", /\bimportScripts\s*\(\s*["'`]\/\//u],
  ["remote worker", /\bWorker\s*\(\s*["'`]\/\//u],
  ["remote style", /@import\s*["']\/\//u],
  ["address of a test server", /\b127\.0\.0\.1\b/u],
  ["remote resource in CSS", /\burl\(\s*["']?\/\//u],
];

const CDN_HOSTS = [
  "ajax.googleapis.com",
  "cdn.skypack.dev",
  "cdnjs.cloudflare.com",
  "esm.run",
  "esm.sh",
  "fonts.googleapis.com",
  "fonts.gstatic.com",
  "jsdelivr.net",
  "unpkg.com",
] as const;

const excerpt = (text: string, index: number): string =>
  text.slice(Math.max(0, index - 40), index + 100);

/** Lists remote code and CDN addresses in one text file of the build. */
export const remoteReferences = (source: string): string[] => {
  const text = source.replaceAll(/https?:\/\//gu, "//");
  const code = REMOTE_CODE.filter(([, pattern]) => pattern.test(text)).map(
    ([label, pattern]) => `${label}: ${excerpt(text, text.search(pattern))}`,
  );
  const hosts = CDN_HOSTS.filter((host) => text.includes(host)).map(
    (host) => `CDN ${host}: ${excerpt(text, text.indexOf(host))}`,
  );
  return [...code, ...hosts];
};

/** The runner packs its scripts, so `engine.js.<hash>.gz` is read like any other script. */
const PACKED = /\.[\da-f]{16}\.gz$/u;

const readText = (file: string): string => {
  const bytes = readFileSync(file);
  return (PACKED.test(file) ? gunzipSync(bytes) : bytes).toString("utf8");
};

const checkBuild = (browser: string): void => {
  const directory = path.join(RELEASE, `${browser}-mv3`);
  const files = globSync("**/*.*", { cwd: directory }).filter((file) =>
    TEXT_FILE.test(file.replace(PACKED, "")),
  );
  if (files.every((file) => !file.includes("python.engine.js"))) {
    throw new Error(`The ${browser} build is missing or has no runner assets`);
  }
  const problems = files.flatMap((file) => {
    const text = readText(path.join(directory, file));
    return remoteReferences(text).map((problem) => `${file}: ${problem}`);
  });
  if (problems.length > 0) {
    throw new Error(`Remote code in the ${browser} build\n${problems.join("\n")}`);
  }
  console.log(`${browser}: no remote code in ${files.length} text files`);
};

if (import.meta.main) {
  checkBuild("chrome");
  checkBuild("firefox");
}
