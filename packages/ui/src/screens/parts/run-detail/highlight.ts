const KEYWORDS = new Set(
  "if else for while do return break continue switch case default sizeof struct typedef goto def in not and or elif import from class lambda pass using namespace new delete".split(
    " ",
  ),
);
const TYPES = new Set(
  "int long short char void unsigned signed double float const static size_t bool auto std cout cin endl print range input".split(
    " ",
  ),
);

export type Token = { readonly text: string; readonly className: string };

const PREPROCESSOR = /^\s*#\s*\w+/y;
const DIRECTIVE = /^\s*#\s*(?:include|define|pragma)\b/u;

type Rule = { readonly pattern: RegExp; readonly className: (text: string) => string };

const wordClass = (text: string): string => {
  if (KEYWORDS.has(text)) {
    return "tok-kw";
  }
  return TYPES.has(text) ? "tok-ty" : "";
};

/** Scanned in order at every position; the first rule that matches there wins. */
const RULES: readonly Rule[] = [
  { pattern: /\/\/.*$/y, className: () => "tok-com" },
  { pattern: /#(?!\s*(?:include|define|pragma)\b).*$/y, className: () => "tok-com" },
  { pattern: /\/\*.*?\*\//y, className: () => "tok-com" },
  { pattern: /"(?:\\.|[^"\\])*"?/y, className: () => "tok-str" },
  { pattern: /'(?:\\.|[^'\\])*'?/y, className: () => "tok-str" },
  { pattern: /\b\d+\b/y, className: () => "tok-num" },
  { pattern: /\b[A-Z_]\w*\b/iy, className: wordClass },
  { pattern: /\s+/y, className: () => "" },
];

const matchAt = (line: string, index: number): Token => {
  if (index === 0) {
    PREPROCESSOR.lastIndex = 0;
    const directive = PREPROCESSOR.exec(line)?.[0];
    if (directive !== undefined && DIRECTIVE.test(directive)) {
      return { text: directive, className: "tok-pp" };
    }
  }
  for (const { className, pattern } of RULES) {
    pattern.lastIndex = index;
    const text = pattern.exec(line)?.[0];
    if (text !== undefined && text !== "") {
      return { text, className: className(text) };
    }
  }
  return { text: line.slice(index, index + 1), className: "" };
};

/** A line-local highlighter, enough for C, C++ and Python snippets. */
export const tokenize = (line: string): readonly Token[] => {
  const tokens: Token[] = [];
  for (let index = 0; index < line.length; ) {
    const token = matchAt(line, index);
    tokens.push(token);
    index += token.text.length;
  }
  return tokens;
};
