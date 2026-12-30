import type { Language, LanguageFamily } from "@better-judge/contract";

const CPP_HINT =
  /#include\s*<(?:iostream|vector|algorithm|string|bits\/stdc\+\+\.h)>|\busing\s+namespace\s+std\b|\bstd::/u;
const C_HINT = /#include\s*<stdio\.h>|\bprintf\s*\(|\bscanf\s*\(/u;
const isPythonLine = (line: string): boolean => {
  const text = line.trimStart();
  return (
    text.startsWith("def ") ||
    text.startsWith("import ") ||
    (text.startsWith("from ") && text.includes(" import "))
  );
};

const FAMILY_BY_EXTENSION: Readonly<Record<string, LanguageFamily>> = {
  c: "c",
  cpp: "cpp",
  cc: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  hh: "cpp",
  py: "python",
  pyw: "python",
};

// The file picker accepts these as text. Only .h and .txt also get a content check.
const EXTRA_UPLOAD_EXTENSIONS = [
  "h",
  "rs",
  "go",
  "java",
  "pas",
  "cs",
  "kt",
  "js",
  "ts",
  "txt",
] as const;

export const UPLOAD_FILE_ACCEPT: string = [
  ...Object.keys(FAMILY_BY_EXTENSION),
  ...EXTRA_UPLOAD_EXTENSIONS,
]
  .map((extension) => `.${extension}`)
  .join(",");

const familyForExtension = (extension: string): LanguageFamily | null =>
  Object.hasOwn(FAMILY_BY_EXTENSION, extension) ? (FAMILY_BY_EXTENSION[extension] ?? null) : null;

const languageFamilyOf = (language: Language | undefined): LanguageFamily | null => {
  if (language === undefined) {
    return null;
  }
  if (language.toolchain !== undefined) {
    return language.toolchain.family;
  }
  const extension = language.sourceExtension?.trim().replace(/^\./u, "").toLowerCase();
  return extension === undefined || extension === "" ? null : familyForExtension(extension);
};

const sniffFamily = (content: string): LanguageFamily | null => {
  if (CPP_HINT.test(content)) {
    return "cpp";
  }
  if (C_HINT.test(content)) {
    return "c";
  }
  return content.split("\n").some((line) => isPythonLine(line)) ? "python" : null;
};

/** The language family of an uploaded file: by extension, or by its content for .h and .txt. */
export const detectLanguageFamily = (fileName: string, content: string): LanguageFamily | null => {
  const dot = fileName.lastIndexOf(".");
  if (dot === -1) {
    return null;
  }
  const extension = fileName.slice(dot + 1).toLowerCase();
  const byExtension = familyForExtension(extension);
  if (byExtension !== null) {
    return byExtension;
  }
  return extension === "h" || extension === "txt" ? sniffFamily(content) : null;
};

export type UploadLanguageMatch =
  | { readonly kind: "matched"; readonly language: Language }
  | { readonly kind: "none" }
  | { readonly kind: "switched"; readonly language: Language }
  | { readonly kind: "unavailable" };

/**
Matches an uploaded file's family against the problem's allowed languages, preferring the
already-selected compiler when it belongs to the same family.
*/
export const resolveUploadLanguage = (
  languages: readonly Language[],
  current: Language | undefined,
  family: LanguageFamily | null,
): UploadLanguageMatch => {
  if (family === null) {
    return { kind: "none" };
  }
  if (current !== undefined && languageFamilyOf(current) === family) {
    return { kind: "matched", language: current };
  }
  const found = languages.find((language) => languageFamilyOf(language) === family);
  return found === undefined ? { kind: "unavailable" } : { kind: "switched", language: found };
};
