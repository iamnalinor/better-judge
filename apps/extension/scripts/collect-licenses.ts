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
// The build tools, CLI and Node-only dependencies of these three packages do not ship.
const LEAVES = new Set(["pyodide", "wxt", "katex"]);
const PYTHON = "3.12.7";
const PYODIDE = "0.27.7";
const SDK = "wasi-sdk-33";

type ReviewedPackage = {
  readonly version: string;
  readonly file: string;
  readonly title: string;
  readonly replacesLicense?: boolean;
  readonly source?: string;
};

// A separately supplied license or a supplement to the package's own terms.
const REVIEWED = new Map<string, ReviewedPackage>([
  [
    "pyodide",
    {
      version: PYODIDE,
      file: "pyodide",
      title: "Pyodide",
      replacesLicense: true,
      source: `https://github.com/pyodide/pyodide/tree/${PYODIDE}`,
    },
  ],
  ["wxt", { version: "0.21.5", file: "wxt", title: "WXT", replacesLicense: true }],
  ["katex", { version: "0.19.1", file: "katex-fonts", title: "KaTeX fonts" }],
  ["monaco-editor", { version: "0.58.0", file: "codicons", title: "Codicons in monaco-editor" }],
  [
    "browsercc",
    {
      version: "0.1.1",
      file: "llvm",
      title: `LLVM, Clang, LLD, libc++, libc++abi, libunwind, ${SDK} and browsercc`,
    },
  ],
]);

const BUNDLED: readonly (readonly [title: string, file: string])[] = [
  [`CPython ${PYTHON}`, "cpython"],
  ["Software included in CPython", "cpython-incorporated"],
  // CPython v3.12.7 Modules/_hacl/Hacl_Hash_{MD5,SHA1,SHA2,SHA3}.c share this MIT header.
  [`HACL* in CPython ${PYTHON}`, "hacl"],
  // Pyodide 0.27.7 Makefile.envs enables USE_BZIP2. Emscripten 3.1.58 tools/ports/bzip2.py
  // pins https://github.com/emscripten-ports/bzip2/blob/1.0.6/LICENSE.
  ["bzip2 1.0.6", "bzip2"],
  ["Emscripten 3.1.58", "emscripten"],
  ["wasi-libc", "wasi-libc"],
  ["wasi-libc, MIT License", "wasi-libc-mit"],
  ["musl", "musl"],
  ["musl-fts", "musl-fts"],
  ["cloudlibc", "cloudlibc"],
  ["JetBrains Mono", "jetbrains-mono"],
];

const manifestSchema = z.object({
  name: z.string(),
  version: z.string(),
  dependencies: z.record(z.string(), z.string()).default({}),
});

const readText = (file: string): string => readFileSync(file, "utf8").trim();

export const readLicense = (file: string): string => {
  const text = readText(file);
  if (text === "") {
    throw new Error(`Empty license file: ${file}`);
  }
  return text;
};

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

const TERMS = /^(?:licen[cs]e|copying)(?:$|[._-])/iu;
const NOTICE = /^(?:notice|thirdpartynotices)/iu;

export const libraryText = (title: string, directory: string, hasManualLicense = false): string => {
  const files = readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && (TERMS.test(entry.name) || NOTICE.test(entry.name)))
    .map((entry) => entry.name);
  if (!hasManualLicense && files.every((file) => !TERMS.test(file))) {
    throw new Error(
      `${title} has no license file: add its text to licenses/ and register it in REVIEWED with replacesLicense`,
    );
  }
  return files
    .toSorted((a, b) => a.localeCompare(b, "en"))
    .map((file) => readLicense(path.join(directory, file)))
    .join("\n\n");
};

export const reviewedPackage = (name: string, version: string): ReviewedPackage | undefined => {
  const reviewed = REVIEWED.get(name);
  if (reviewed !== undefined && reviewed.version !== version) {
    throw new Error(`Review bundled licenses for ${name} ${version}`);
  }
  return reviewed;
};

/** Adds the libraries that the package in `directory` needs, each version once. */
const collect = (directory: string, found: Map<string, string>): void => {
  for (const name of Object.keys(readManifest(directory).dependencies)) {
    if (isBuildOnly(name)) {
      continue;
    }
    const library = findPackage(name, directory);
    const { version } = readManifest(library);
    const title = `${name} ${version}`;
    if (found.has(title)) {
      continue;
    }
    const isOurs = name.startsWith("@better-judge/");
    const reviewed = reviewedPackage(name, version);
    found.set(title, isOurs ? "" : libraryText(title, library, reviewed?.replacesLicense));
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
    info: z.object({ python: z.literal(PYTHON), version: z.literal(PYODIDE) }),
  });
  const sdk = z.object({ tag: z.literal(SDK) });
  const pythonInfo: unknown = JSON.parse(readText(path.join(python, "pyodide-lock.json")));
  const sdkInfo: unknown = JSON.parse(readText(path.join(runner, "bin/wasi-sdk.json")));
  if (
    readManifest(python).version !== PYODIDE ||
    !lock.safeParse(pythonInfo).success ||
    !sdk.safeParse(sdkInfo).success
  ) {
    throw new Error("Review bundled licenses for the new Pyodide, CPython or wasi-sdk release");
  }
};

export const bundledLibraries = (): Map<string, string> => {
  checkVersions();
  const libraries = new Map<string, string>();
  collect(EXTENSION, libraries);
  return libraries;
};

export const collectLicenses = (): string => {
  const libraries = bundledLibraries();
  const sections = [
    section(
      "Better Judge",
      `${readLicense(path.join(ROOT, "NOTICE"))}\n\n${readLicense(path.join(ROOT, "LICENSE"))}`,
    ),
    ...[...REVIEWED.values()].map(({ title, version, file, source }) => {
      const text = readLicense(path.join(TEXTS, `${file}.txt`));
      return section(
        `${title} ${version}`,
        source === undefined ? text : `Source: ${source}\n\n${text}`,
      );
    }),
    ...BUNDLED.map(([title, file]) => section(title, readLicense(path.join(TEXTS, `${file}.txt`)))),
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
