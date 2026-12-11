import type { languages } from "monaco-editor/editor.js";

import { describe, expect, it } from "vitest";

import { registerEditorCompletions } from "../src/editor/monaco-completions.ts";
import { createFakeMonaco } from "./support/mock-monaco.ts";

describe("C header completions", () => {
  it.each([
    ['#include "std";', '"'],
    ["#include <std>;", ">"],
    ["#include <stdlib.h>;", ">"],
    ['#include "stdlib.h";', '"'],
    ["#include <stdlib.h;", ">"],
    ["#include <std;", ">"],
    ['#include "std utils.h";', '"'],
    ['#include "std/файл.h";', '"'],
    ["#include <std utils.h>;", ">"],
    ["#include <std/файл.h>;", ">"],
    ['#include "std utils.h" // "note"', '"', ' // "note"'],
    ["#include <std/файл.h> /* > */", ">", " /* > */"],
    ['#include "stdlib.h // "note"', '"', ' // "note"'],
    ["#include <stdlib.h/* > */", ">", "/* > */"],
  ])("completes %s with one closing delimiter", (line, close, tail = ";") => {
    type HeaderSuggestion = {
      readonly label: string;
      readonly insertText: string;
      readonly range: { readonly startColumn: number; readonly endColumn: number };
    };
    const fake = createFakeMonaco();
    registerEditorCompletions(fake.api);
    const registration = fake.registerCompletionItemProvider.mock.calls.find(([id]) => id === "c");
    const provider = registration?.[1] as {
      provideCompletionItems: (
        model: object,
        pos: object,
      ) => { suggestions: readonly HeaderSuggestion[] };
    };
    const column = line.indexOf("std") + 4;
    const { suggestions } = provider.provideCompletionItems(
      {
        getWordUntilPosition: () => ({ startColumn: column - 3, endColumn: column }),
        getLineContent: () => line,
      },
      { lineNumber: 1, column },
    );
    const suggestion = suggestions.find(({ label }) => label === "stdio.h");
    expect(suggestion).toBeDefined();
    if (suggestion === undefined) {
      throw new Error("Missing stdio.h");
    }
    const result =
      line.slice(0, suggestion.range.startColumn - 1) +
      suggestion.insertText +
      line.slice(suggestion.range.endColumn - 1);
    expect(result).toBe(`${line.slice(0, column - 4)}stdio.h${close}${tail}`);
  });
});

describe("Python keyword completions", () => {
  it("suggests the 35 reserved Python keywords", () => {
    const fake = createFakeMonaco();
    registerEditorCompletions(fake.api);
    const registration = fake.registerCompletionItemProvider.mock.calls.find(
      ([id]) => id === "python",
    );
    const provider = registration?.[1] as {
      provideCompletionItems: (
        model: object,
        position: object,
      ) => { suggestions: readonly { label: string; kind: languages.CompletionItemKind }[] };
    };
    const { suggestions } = provider.provideCompletionItems(
      {
        getWordUntilPosition: () => ({ startColumn: 1, endColumn: 3 }),
        getLineContent: () => "tr",
      },
      { lineNumber: 1, column: 3 },
    );
    const keywords = suggestions
      .filter(({ kind }) => kind === fake.api.languages.CompletionItemKind.Keyword)
      .map(({ label }) => label);
    expect(keywords).toEqual(
      expect.arrayContaining([
        "assert",
        "async",
        "await",
        "del",
        "except",
        "finally",
        "global",
        "lambda",
        "nonlocal",
        "raise",
        "try",
        "with",
        "yield",
      ]),
    );
    expect(new Set(keywords).size).toBe(35);
  });
});
