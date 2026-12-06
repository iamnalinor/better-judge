import { describe, expect, it } from "vitest";

import { registerEditorCompletions } from "../src/editor/monaco-completions.ts";
import { createFakeMonaco } from "./support/mock-monaco.ts";

describe("C header completions", () => {
  it.each([
    ['#include "std";', '"', '"'],
    ["#include <std>;", "<", ">"],
    ["#include <std;", "<", ">"],
  ])("completes %s with one closing delimiter", (line, open, close) => {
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
    expect(result).toBe(`#include ${open}stdio.h${close};`);
  });
});
