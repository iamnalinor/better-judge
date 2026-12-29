import type { MonacoApi } from "./monaco-loader.ts";

import { type Messages, ru } from "../i18n/messages.ts";

type DocKey = { [K in keyof Messages]: Messages[K] extends string ? K : never }[keyof Messages];
const modelMessages = new WeakMap<object, Messages>();
export const setModelMessages = (model: object, messages: Messages): void => {
  modelMessages.set(model, messages);
};
type FunctionSpec = readonly [name: string, signature: string, doc: DocKey];
type SnippetSpec = readonly [label: string, body: string, doc: DocKey];

type LanguageCompletions = {
  readonly language: "c" | "cpp" | "python";
  readonly keywords: readonly string[];
  readonly functions: readonly FunctionSpec[];
  readonly types: readonly string[];
  readonly extras: readonly string[];
  readonly snippets: readonly SnippetSpec[];
  readonly headers: readonly string[];
};

const C_KEYWORDS =
  "break case char const continue default do double else enum float for if int long return short signed sizeof static struct switch typedef unsigned void while".split(
    " ",
  );

const CPP_KEYWORDS = [
  ...C_KEYWORDS,
  ..."auto bool class constexpr false namespace nullptr private public template true typename using".split(
    " ",
  ),
];

const C_FUNCTIONS: readonly FunctionSpec[] = [
  ["printf", "int printf(const char *fmt, ...)", "printf"],
  ["scanf", "int scanf(const char *fmt, ...)", "scanf"],
  ["puts", "int puts(const char *s)", "puts"],
  ["fgets", "char *fgets(char *s, int n, FILE *stream)", "fgets"],
  ["malloc", "void *malloc(size_t size)", "malloc"],
  ["calloc", "void *calloc(size_t n, size_t size)", "calloc"],
  ["free", "void free(void *p)", "free"],
  ["qsort", "void qsort(void *base, size_t n, size_t size, ...)", "qsort"],
];

const C_TYPES = "size_t FILE int64_t uint64_t int32_t uint32_t".split(" ");
const C_HEADERS = "stdio.h stdlib.h string.h math.h stdint.h stdbool.h".split(" ");
const CPP_HEADERS = [
  ..."iostream vector string algorithm map set queue bits/stdc++.h".split(" "),
  ...C_HEADERS,
];
const CPP_STD = "cin cout vector string pair sort min max getline".split(" ");

const PY_KEYWORDS =
  "False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield".split(
    " ",
  );

const PY_FUNCTIONS: readonly FunctionSpec[] = [
  ["input", "input() -> str", "pythonInput"],
  ["print", "print(*values, sep=' ', end='\\n')", "print"],
  ["int", "int(x) -> int", "int"],
  ["len", "len(s) -> int", "len"],
  ["range", "range(start, stop, step)", "range"],
  ["map", "map(func, iterable)", "map"],
  ["sorted", "sorted(iterable, key=None, reverse=False)", "sorted"],
];

const C_SNIPPETS: readonly SnippetSpec[] = [
  ["main", "#include <stdio.h>\n\nint main(void) {\n\t${0}\n\treturn 0;\n}", "starter"],
  ["for", "for (int ${1:i} = 0; ${1:i} < ${2:n}; ${1:i}++) {\n\t${0}\n}", "forLoop"],
];

const CPP_SNIPPETS: readonly SnippetSpec[] = [
  [
    "main",
    "#include <iostream>\nusing namespace std;\n\nint main() {\n\tios::sync_with_stdio(false);\n\tcin.tie(nullptr);\n\t${0}\n\treturn 0;\n}",
    "starter",
  ],
  ["for", "for (int ${1:i} = 0; ${1:i} < ${2:n}; ${1:i}++) {\n\t${0}\n}", "forLoop"],
];

const PY_SNIPPETS: readonly SnippetSpec[] = [
  ["main", "def main():\n\t${0:pass}\n\n\nmain()", "starter"],
  ["readints", "${1:a} = list(map(int, input().split()))", "readNumbers"],
];

const LANGUAGE_SPECS: readonly LanguageCompletions[] = [
  {
    language: "c",
    keywords: C_KEYWORDS,
    functions: C_FUNCTIONS,
    types: C_TYPES,
    extras: [],
    snippets: C_SNIPPETS,
    headers: C_HEADERS,
  },
  {
    language: "cpp",
    keywords: CPP_KEYWORDS,
    functions: C_FUNCTIONS,
    types: C_TYPES,
    extras: CPP_STD,
    snippets: CPP_SNIPPETS,
    headers: CPP_HEADERS,
  },
  {
    language: "python",
    keywords: PY_KEYWORDS,
    functions: PY_FUNCTIONS,
    types: [],
    extras: [],
    snippets: PY_SNIPPETS,
    headers: [],
  },
];

const INCLUDE_RE = /^\s*#\s*include\s*[<"]([\w./+-]*)$/;
const TRIGGER_TAIL_RE = /[<".]$/;

const headerSuffixLength = (suffix: string, closeChar: string): number => {
  // A delimiter inside a trailing comment does not close an unfinished include.
  const comment = suffix.search(/\/[/*]/);
  const header = comment === -1 ? suffix : suffix.slice(0, comment);
  const close = header.indexOf(closeChar);
  return close === -1 ? (header.split(";", 1)[0]?.trimEnd().length ?? 0) : close + 1;
};

const registeredApis = new WeakSet<MonacoApi>();

const buildSuggestions = (
  monaco: MonacoApi,
  { spec, messages }: { readonly spec: LanguageCompletions; readonly messages: Messages },
  range: {
    readonly startLineNumber: number;
    readonly endLineNumber: number;
    readonly startColumn: number;
    readonly endColumn: number;
  },
) => {
  const kinds = monaco.languages.CompletionItemKind;
  const snippetRule = monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet;
  return [
    ...spec.snippets.map(([label, body, doc]) => ({
      label,
      kind: kinds.Snippet,
      insertText: body,
      insertTextRules: snippetRule,
      detail: messages[doc],
      range,
      sortText: `0${label}`,
    })),
    ...spec.functions.map(([label, signature, doc]) => ({
      label,
      kind: kinds.Function,
      insertText: `${label}(\${1})`,
      insertTextRules: snippetRule,
      detail: signature,
      documentation: messages[doc],
      range,
      sortText: `1${label}`,
    })),
    ...spec.keywords.map((label) => ({
      label,
      kind: kinds.Keyword,
      insertText: label,
      range,
      sortText: `2${label}`,
    })),
    ...spec.types.map((label) => ({
      label,
      kind: kinds.Class,
      insertText: label,
      range,
      sortText: `2${label}`,
    })),
    ...spec.extras.map((label) => ({
      label,
      kind: kinds.Variable,
      insertText: label,
      range,
      sortText: `2${label}`,
    })),
  ];
};

/** Registers basic C, C++, and Python completion providers once per Monaco instance. */
export const registerEditorCompletions = (monaco: MonacoApi): void => {
  if (registeredApis.has(monaco)) {
    return;
  }
  registeredApis.add(monaco);

  for (const spec of LANGUAGE_SPECS) {
    monaco.languages.registerCompletionItemProvider(spec.language, {
      triggerCharacters: ["<", '"', "."],
      provideCompletionItems: (model, pos) => {
        const word = model.getWordUntilPosition(pos);
        const range = {
          startLineNumber: pos.lineNumber,
          endLineNumber: pos.lineNumber,
          startColumn: word.startColumn,
          endColumn: word.endColumn,
        };
        const line = model.getLineContent(pos.lineNumber);
        const before = line.slice(0, pos.column - 1);
        const includeMatch = INCLUDE_RE.exec(before);
        if (includeMatch !== null) {
          const typed = includeMatch[1] ?? "";
          const closeChar = before.includes("<") ? ">" : '"';
          const headerRange = {
            ...range,
            startColumn: pos.column - typed.length,
            endColumn: pos.column + headerSuffixLength(line.slice(pos.column - 1), closeChar),
          };
          return {
            suggestions: spec.headers.map((header) => ({
              label: header,
              kind: monaco.languages.CompletionItemKind.File,
              insertText: `${header}${closeChar}`,
              range: headerRange,
            })),
          };
        }
        return TRIGGER_TAIL_RE.test(before)
          ? { suggestions: [] }
          : {
              suggestions: buildSuggestions(
                monaco,
                { spec, messages: modelMessages.get(model) ?? ru },
                range,
              ),
            };
      },
    });
  }
};
