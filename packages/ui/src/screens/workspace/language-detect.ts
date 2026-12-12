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
  const extension = fileName.toLowerCase().split(".").pop() ?? "";
  const byExtension = FAMILY_BY_EXTENSION[extension];
  if (byExtension !== undefined) {
    return byExtension;
  }
  return extension === "h" || extension === "txt" ? sniffFamily(content) : null;
};

/** The first contest language of the detected family, unless the current one already is. */
export const languageForFile = (
  languages: readonly Language[],
  current: Language | undefined,
  family: LanguageFamily | null,
): Language | undefined => {
  return family === null || current?.toolchain?.family === family
    ? undefined
    : languages.find((language) => language.toolchain?.family === family);
};
