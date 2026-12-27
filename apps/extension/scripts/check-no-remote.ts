import { existsSync, globSync, readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";

const RELEASE = path.join(import.meta.dirname, "../dist");
const TEXT_FILE = /\.(?:css|html|js|json|mjs|svg)$/u;

/** Tested against text with the scheme cut off, so `https://host` and `//host` look the same. */
const REMOTE_CODE: readonly (readonly [string, RegExp])[] = [
  ["remote script, style or frame", /<(?:iframe|link|script)\s[^>]*(?:href|src)\s*=\s*["']?\/\//iu],
  ["remote dynamic import", /\bimport\s*\(\s*["'`]\/\//u],
  ["remote import", /\b(?:from|import)\s*["']\/\//u],
  ["remote importScripts", /\bimportScripts\s*\(\s*["'`]\/\//u],
  ["remote worker", /\bWorker\s*\(\s*["'`]\/\//u],
  ["remote style", /@import\s*["']\/\//u],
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

/**
The single CDN string in the unmodified npm release of Pyodide 0.27.7. It runs only inside the
sandboxed worker under `default-src 'none'; connect-src 'none'`, with `indexURL` served from
bundled assets. Stripping at most one exact match in `python.engine.js` keeps Pyodide unmodified
without weakening checks on any other code or URL.
*/
export const PYODIDE_CDN_SNIPPET =
  "n.setCdnUrl(`https://cdn.jsdelivr.net/pyodide/v${d.version}/full/`)";

/** The runner packs its scripts, so `engine.js.<hash>.gz` is read like any other script. */
const PACKED = /\.[\da-f]{16}\.gz$/u;
const PYODIDE_ENGINE_FILE = /^bj\/runner\/python\.engine\.js\.[\da-f]{16}\.gz$/u;
const SANDBOX_META_CSP = /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/iu;

const excerpt = (text: string, index: number): string =>
  text.slice(Math.max(0, index - 40), index + 100);

/** Lists remote code and CDN addresses in one text file of the build. */
export const remoteReferences = (
  source: string,
  { allowPyodideCdn = false }: { readonly allowPyodideCdn?: boolean } = {},
): string[] => {
  const scrubbed = allowPyodideCdn ? source.replace(PYODIDE_CDN_SNIPPET, "") : source;
  const text = scrubbed.replaceAll(/https?:\/\//giu, "//");
  const code = REMOTE_CODE.filter(([, pattern]) => pattern.test(text)).map(
    ([label, pattern]) => `${label}: ${excerpt(text, text.search(pattern))}`,
  );
  const hosts = CDN_HOSTS.filter((host) => text.includes(host)).map(
    (host) => `CDN ${host}: ${excerpt(text, text.indexOf(host))}`,
  );
  return [...code, ...hosts];
};

/** Checks that `sandbox.html` blocks all network requests via its meta CSP. */
export const sandboxPolicyProblems = (html: string): string[] => {
  const match = SANDBOX_META_CSP.exec(html);
  const policy = match?.[1] ?? "";
  if (policy === "") {
    return ["bj/runner/sandbox.html is missing its meta Content-Security-Policy"];
  }
  const problems: string[] = [];
  if (!policy.includes("default-src 'none'")) {
    problems.push("bj/runner/sandbox.html CSP must include default-src 'none'");
  }
  if (!policy.includes("connect-src 'none'")) {
    problems.push("bj/runner/sandbox.html CSP must include connect-src 'none'");
  }
  return problems;
};

const readText = (file: string): string => {
  const bytes = readFileSync(file);
  return (PACKED.test(file) ? gunzipSync(bytes) : bytes).toString("utf8");
};

/** Checks one unpacked build directory for remote code, CDN URLs and sandbox network isolation. */
export const checkNoRemoteDir = (directory: string, browser: string): void => {
  const sandboxPath = path.join(directory, "bj/runner/sandbox.html");
  if (!existsSync(sandboxPath)) {
    throw new Error(`The ${browser} build is missing bj/runner/sandbox.html`);
  }
  const sandboxProblems = sandboxPolicyProblems(readText(sandboxPath));
  if (sandboxProblems.length > 0) {
    throw new Error(`Unsafe sandbox in the ${browser} build\n${sandboxProblems.join("\n")}`);
  }
  const files = globSync("**/*.*", { cwd: directory }).filter((file) =>
    TEXT_FILE.test(file.replace(PACKED, "")),
  );
  const hasPythonEngine = files.some((file) =>
    PYODIDE_ENGINE_FILE.test(file.replaceAll("\\", "/")),
  );
  if (!hasPythonEngine) {
    throw new Error(`The ${browser} build is missing or has no runner assets`);
  }
  const problems = files.flatMap((file) => {
    const normalized = file.replaceAll("\\", "/");
    const text = readText(path.join(directory, file));
    return remoteReferences(text, {
      allowPyodideCdn: PYODIDE_ENGINE_FILE.test(normalized),
    }).map((problem) => `${normalized}: ${problem}`);
  });
  if (problems.length > 0) {
    throw new Error(`Remote code in the ${browser} build\n${problems.join("\n")}`);
  }
  console.log(`${browser}: no remote code in ${files.length} text files`);
};

if (import.meta.main) {
  const [browserArg, dirArg] = process.argv.slice(2);
  if (browserArg === undefined) {
    checkNoRemoteDir(path.join(RELEASE, "chrome-mv3"), "chrome");
    checkNoRemoteDir(path.join(RELEASE, "firefox-mv3"), "firefox");
  } else {
    if (dirArg === undefined || dirArg === "") {
      throw new Error("Usage: check-no-remote.ts [<browser> <dir>]");
    }
    checkNoRemoteDir(path.resolve(dirArg), browserArg);
  }
}
