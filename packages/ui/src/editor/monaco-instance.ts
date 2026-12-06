import type { RefObject } from "react";

import { registerEditorCompletions } from "./monaco-completions.ts";
import {
  type MonacoApi,
  type MonacoEditorInstance,
  type MonacoLanguageId,
  type MonacoTextModel,
  resolveMonacoLanguage,
} from "./monaco-loader.ts";
import { MONACO_THEME_NAME, subscribeMonacoTheme } from "./monaco-theme.ts";

export type LatestEditorProps = {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly language: string;
  readonly readOnly: boolean;
  readonly ariaLabel: string;
};

export type MountedMonaco = {
  readonly monaco: MonacoApi;
  readonly editor: MonacoEditorInstance;
  readonly model: MonacoTextModel;
  readonly dispose: () => void;
};

const readMonoFont = (): string | undefined => {
  if (typeof document === "undefined") {
    return undefined;
  }
  const value = getComputedStyle(document.documentElement).getPropertyValue("--mono").trim();
  return value.length > 0 ? value : undefined;
};

const restoreSelection = (
  editor: MonacoEditorInstance,
  model: MonacoTextModel,
  textarea: HTMLTextAreaElement | null,
): void => {
  const fallbackEnd = model.getValue().length;
  const start = textarea?.selectionStart ?? fallbackEnd;
  const end = textarea?.selectionEnd ?? start;
  const startPos = model.getPositionAt(start);
  const endPos = model.getPositionAt(end);
  editor.setSelection({
    startLineNumber: startPos.lineNumber,
    startColumn: startPos.column,
    endLineNumber: endPos.lineNumber,
    endColumn: endPos.column,
  });
  if (textarea !== null && document.activeElement === textarea) {
    editor.focus();
  }
};

const createEditorInstance = (params: {
  readonly monaco: MonacoApi;
  readonly host: HTMLDivElement;
  readonly model: MonacoTextModel;
  readonly languageId: MonacoLanguageId;
  readonly readOnly: boolean;
  readonly ariaLabel: string;
}): MonacoEditorInstance => {
  const fontFamily = readMonoFont();
  return params.monaco.editor.create(params.host, {
    model: params.model,
    theme: MONACO_THEME_NAME,
    automaticLayout: true,
    minimap: { enabled: false },
    ...(fontFamily !== undefined && { fontFamily }),
    fontSize: 13,
    lineHeight: 21,
    fontLigatures: false,
    tabSize: 4,
    insertSpaces: params.languageId === "python",
    detectIndentation: false,
    scrollBeyondLastLine: false,
    padding: { top: 12, bottom: 12 },
    overviewRulerLanes: 0,
    overviewRulerBorder: false,
    hideCursorInOverviewRuler: true,
    glyphMargin: false,
    folding: false,
    lineNumbersMinChars: 3,
    lineDecorationsWidth: 12,
    renderLineHighlight: "line",
    quickSuggestions: { other: true, comments: false, strings: false },
    suggestOnTriggerCharacters: true,
    wordBasedSuggestions: "currentDocument",
    snippetSuggestions: "top",
    bracketPairColorization: { enabled: false },
    guides: { indentation: true, bracketPairs: false },
    scrollbar: {
      verticalScrollbarSize: 10,
      horizontalScrollbarSize: 10,
      useShadows: false,
      alwaysConsumeMouseWheel: false,
    },
    stickyScroll: { enabled: false },
    contextmenu: false,
    fixedOverflowWidgets: true,
    readOnly: params.readOnly,
    ariaLabel: params.ariaLabel,
  });
};

/** Mounts Monaco into host, restores fallback textarea selection, and returns a single dispose handle. */
export const mountMonacoInstance = (params: {
  readonly monaco: MonacoApi;
  readonly host: HTMLDivElement;
  readonly textarea: HTMLTextAreaElement | null;
  readonly latestRef: RefObject<LatestEditorProps>;
  readonly syncingRef: RefObject<boolean>;
}): MountedMonaco => {
  registerEditorCompletions(params.monaco);
  const stopTheme = subscribeMonacoTheme(params.monaco);
  const latest = params.latestRef.current;
  const languageId = resolveMonacoLanguage(latest.language);
  const model = params.monaco.editor.createModel(latest.value, languageId);
  model.updateOptions({ tabSize: 4, indentSize: 4, insertSpaces: languageId === "python" });

  const editor = createEditorInstance({
    monaco: params.monaco,
    host: params.host,
    model,
    languageId,
    readOnly: latest.readOnly,
    ariaLabel: latest.ariaLabel,
  });
  const contentSub = editor.onDidChangeModelContent(() => {
    if (!params.syncingRef.current) {
      params.latestRef.current.onChange(model.getValue());
    }
  });
  restoreSelection(editor, model, params.textarea);

  return {
    monaco: params.monaco,
    editor,
    model,
    dispose: () => {
      contentSub.dispose();
      stopTheme();
      editor.dispose();
      model.dispose();
    },
  };
};
