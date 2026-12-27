import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { z } from "zod";

/**
Writes `public/licenses.txt`: our license and those of everything the package contains. Libraries
come from the production dependencies, so a new one gets into the list by itself. The texts that
npm packages leave out are in `licenses/`.
*/
const EXTENSION = path.join(import.meta.dirname, "..");
const ROOT = path.join(EXTENSION, "../..");
const TEXTS = path.join(EXTENSION, "licenses");
const OUTPUT = path.join(EXTENSION, "public/licenses.txt");

/** Used only during the build. */
const isBuildOnly = (name: string): boolean => name.startsWith("@types/");
// These packages ship no license file. WXT helpers, the KaTeX renderer and the Python
// assets run in the browser without the build tools, CLI and Node-only dependencies.
const LICENSED_SEPARATELY = new Set(["pyodide", "wxt"]);
const LEAVES = new Set([...LICENSED_SEPARATELY, "katex"]);

const BUNDLED: readonly (readonly [title: string, file: string])[] = [
  ["Pyodide 0.27.7", "pyodide"],
  ["CPython 3.12.7", "cpython"],
  ["Software included in CPython", "cpython-incorporated"],
  ["Emscripten", "emscripten"],
  ["LLVM, Clang, LLD, libc++, libc++abi, libunwind and wasi-sdk", "llvm"],
  ["wasi-libc", "wasi-libc"],
  ["wasi-libc, MIT License", "wasi-libc-mit"],
  ["musl", "musl"],
  ["musl-fts", "musl-fts"],
  ["cloudlibc", "cloudlibc"],
  ["JetBrains Mono", "jetbrains-mono"],
  ["KaTeX fonts", "katex-fonts"],
  ["Codicons", "codicons"],
  ["WXT", "wxt"],
];

const manifestSchema = z.object({
  name: z.string(),
  version: z.string(),
  dependencies: z.record(z.string(), z.string()).default({}),
});

const readText = (file: string): string => readFileSync(file, "utf8").trim();

const readManifest = (directory: string) => {
  const text = readText(path.join(directory, "package.json"));
  return manifestSchema.parse(JSON.parse(text));
};

/** Finds an installed dependency the way Node.js does. `exports` would hide its manifest. */
const findPackage = (name: string, from: string): string => {
  const directory = path.join(from, "node_modules", name);
  if (existsSync(directory)) {
    return realpathSync(directory);
  }
  const parent = path.dirname(from);
  if (parent === from) {
    throw new Error(`${name} is not installed`);
  }
  return findPackage(name, parent);
};

export const libraryText = (title: string, directory: string): string => {
  const files = readdirSync(directory, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() && /^(?:licen[cs]e|copying|notice|thirdpartynotices)/iu.test(entry.name),
    )
    .map((entry) => entry.name);
  if (files.length === 0) {
    throw new Error(`${title} has no license file: add its text to licenses/`);
  }
  return files
    .toSorted((a, b) => a.localeCompare(b, "en"))
    .map((file) => readText(path.join(directory, file)))
    .join("\n\n");
};

/** Adds the libraries that the package in `directory` needs, each version once. */
const collect = (directory: string, found: Map<string, string>): void => {
  for (const name of Object.keys(readManifest(directory).dependencies)) {
    if (isBuildOnly(name)) {
      continue;
    }
    const library = findPackage(name, directory);
    const title = `${name} ${readManifest(library).version}`;
    if (found.has(title)) {
      continue;
    }
    const isOurs = name.startsWith("@better-judge/");
    found.set(title, isOurs || LICENSED_SEPARATELY.has(name) ? "" : libraryText(title, library));
    if (!LEAVES.has(name)) {
      collect(library, found);
    }
  }
};

const section = (title: string, text: string): string =>
  `${"=".repeat(80)}\n${title}\n${"=".repeat(80)}\n\n${text}\n`;

/** A runtime update needs a fresh review of its separately supplied license texts. */
const checkVersions = (): void => {
  const runner = findPackage("@better-judge/runner", EXTENSION);
  const python = findPackage("pyodide", runner);
  const lock = z.object({
    info: z.object({ python: z.literal("3.12.7"), version: z.literal("0.27.7") }),
  });
  const sdk = z.object({ tag: z.literal("wasi-sdk-33") });
  const pythonInfo: unknown = JSON.parse(readText(path.join(python, "pyodide-lock.json")));
  const sdkInfo: unknown = JSON.parse(readText(path.join(runner, "bin/wasi-sdk.json")));
  if (
    readManifest(python).version !== "0.27.7" ||
    !lock.safeParse(pythonInfo).success ||
    !sdk.safeParse(sdkInfo).success
  ) {
    throw new Error("Review bundled licenses for the new Pyodide, CPython or wasi-sdk release");
  }
};

export const collectLicenses = (): string => {
  checkVersions();
  const libraries = new Map<string, string>();
  collect(EXTENSION, libraries);
  const sections = [
    section(
      "Better Judge",
      `${readText(path.join(ROOT, "NOTICE"))}\n\n${readText(path.join(ROOT, "LICENSE"))}`,
    ),
    ...BUNDLED.map(([title, file]) => section(title, readText(path.join(TEXTS, `${file}.txt`)))),
    ...[...libraries]
      .filter(([, text]) => text !== "")
      .toSorted(([a], [b]) => a.localeCompare(b, "en"))
      .map(([title, text]) => section(title, text)),
  ];
  return sections.join("\n");
};

if (import.meta.main) {
  const text = collectLicenses();
  mkdirSync(path.dirname(OUTPUT), { recursive: true });
  writeFileSync(OUTPUT, text);
}
