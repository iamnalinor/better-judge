import { vi } from "vitest";

import type { MonacoApi } from "../../src/editor/monaco-loader.ts";

export type FakeSelection = {
  readonly selectionStartLineNumber: number;
  readonly selectionStartColumn: number;
  readonly positionLineNumber: number;
  readonly positionColumn: number;
};

export type FakeMonacoControls = {
  readonly api: MonacoApi;
  readonly createModel: ReturnType<typeof vi.fn>;
  readonly createEditor: ReturnType<typeof vi.fn>;
  readonly defineTheme: ReturnType<typeof vi.fn>;
  readonly setTheme: ReturnType<typeof vi.fn>;
  readonly setModelLanguage: ReturnType<typeof vi.fn>;
  readonly registerCompletionItemProvider: ReturnType<typeof vi.fn>;
  readonly lastModel: () => FakeModel | null;
  readonly lastEditor: () => FakeEditor | null;
};

export type FakeModel = {
  onDidChangeContent: FakeEditor["onDidChangeModelContent"];
  getValue: () => string;
  setValue: (next: string) => void;
  getLanguageId: () => string;
  updateOptions: ReturnType<typeof vi.fn>;
  getPositionAt: (offset: number) => { readonly lineNumber: number; readonly column: number };
  dispose: ReturnType<typeof vi.fn>;
  setLanguageInternal: (lang: string) => void;
  setValueFromUser: (next: string) => void;
};

export type FakeEditor = {
  dispose: ReturnType<typeof vi.fn>;
  focus: ReturnType<typeof vi.fn>;
  layout: ReturnType<typeof vi.fn>;
  revealPositionInCenterIfOutsideViewport: ReturnType<typeof vi.fn>;
  updateOptions: ReturnType<typeof vi.fn>;
  setSelection: ReturnType<typeof vi.fn>;
  onDidChangeModelContent: (listener: () => void) => { readonly dispose: () => void };
  lastSelection: () => FakeSelection | null;
  disposed: () => boolean;
};

const positionAtOffset = (
  text: string,
  offset: number,
): { readonly lineNumber: number; readonly column: number } => {
  const clamped = Math.max(0, Math.min(text.length, offset));
  const slice = text.slice(0, clamped);
  const lines = slice.split("\n");
  const lastLine = lines.at(-1) ?? "";
  return { lineNumber: lines.length, column: lastLine.length + 1 };
};

export const createFakeMonaco = (options?: {
  readonly onFocus?: (host: HTMLElement) => void;
  readonly onSetSelection?: (host: HTMLElement, selection: FakeSelection) => void;
}): FakeMonacoControls => {
  let activeModel: FakeModel | null = null;
  let activeEditor: FakeEditor | null = null;

  const createModel = vi.fn((initialValue: string, initialLanguage: string): FakeModel => {
    const contentListeners = new Set<() => void>();
    let value = initialValue;
    let languageId = initialLanguage;
    const setValue = (next: string): void => {
      value = next;
      for (const listener of contentListeners) {
        listener();
      }
    };
    const model: FakeModel = {
      getValue: () => value,
      setValue,
      setValueFromUser: setValue,
      onDidChangeContent: (listener: () => void) => {
        contentListeners.add(listener);
        return {
          dispose: () => {
            contentListeners.delete(listener);
          },
        };
      },
      getLanguageId: () => languageId,
      setLanguageInternal: (nextLang: string) => {
        languageId = nextLang;
      },
      updateOptions: vi.fn(),
      getPositionAt: (offset: number) => positionAtOffset(value, offset),
      dispose: vi.fn(),
    };
    activeModel = model;
    return model;
  });

  const createEditor = vi.fn(
    (host: HTMLElement, { model }: { readonly model: FakeModel }): FakeEditor => {
      let isDisposed = false;
      let selection: FakeSelection | null = null;
      const editor: FakeEditor = {
        dispose: vi.fn(() => {
          isDisposed = true;
        }),
        focus: vi.fn(() => {
          options?.onFocus?.(host);
        }),
        layout: vi.fn(),
        revealPositionInCenterIfOutsideViewport: vi.fn(),
        updateOptions: vi.fn(),
        setSelection: vi.fn((next: FakeSelection) => {
          selection = next;
          options?.onSetSelection?.(host, next);
        }),
        onDidChangeModelContent: model.onDidChangeContent,
        lastSelection: () => selection,
        disposed: () => isDisposed,
      };
      activeEditor = editor;
      return editor;
    },
  );

  const defineTheme = vi.fn();
  const setTheme = vi.fn();
  const setModelLanguage = vi.fn((model: FakeModel, lang: string) => {
    model.setLanguageInternal(lang);
  });
  const registerCompletionItemProvider = vi.fn(() => ({ dispose: vi.fn() }));

  // Minimal runtime shape matching the MonacoApi surface used by CodeEditor, theme, and completions.
  const api = {
    editor: {
      ScrollType: { Immediate: 1 },
      create: createEditor,
      createModel,
      defineTheme,
      setTheme,
      setModelLanguage,
    },
    languages: {
      CompletionItemKind: {
        Snippet: 27,
        Function: 1,
        Keyword: 17,
        Class: 5,
        Variable: 4,
        File: 20,
      },
      CompletionItemInsertTextRule: {
        InsertAsSnippet: 4,
      },
      registerCompletionItemProvider,
    },
  } as unknown as MonacoApi;

  return {
    api,
    createModel,
    createEditor,
    defineTheme,
    setTheme,
    setModelLanguage,
    registerCompletionItemProvider,
    lastModel: () => activeModel,
    lastEditor: () => activeEditor,
  };
};
