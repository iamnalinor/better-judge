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

export type SelectionDirection = "backward" | "forward" | "none";

export type TextareaHandoff = {
  readonly start: null | number;
  readonly end: null | number;
  readonly direction: SelectionDirection;
  readonly hadFocus: boolean;
};

const readMonoFont = (): string | undefined => {
  if (typeof document === "undefined") {
    return undefined;
  }
  const value = getComputedStyle(document.documentElement).getPropertyValue("--mono").trim();
  return value.length > 0 ? value : undefined;
};

/** Captures selection offsets, direction, and focus state from the fallback textarea before unmounting it. */
export const captureTextareaHandoff = (textarea: HTMLTextAreaElement | null): TextareaHandoff => {
  if (textarea === null) {
    return { start: null, end: null, direction: "none", hadFocus: false };
  }
  return {
    start: textarea.selectionStart,
    end: textarea.selectionEnd,
    direction: textarea.selectionDirection,
    hadFocus: typeof document !== "undefined" && document.activeElement === textarea,
  };
};

/** Restores caret selection (including backward direction) and focus once the Monaco host is visible. */
export const applyEditorHandoff = (mounted: MountedMonaco, handoff: TextareaHandoff): void => {
  const fallbackEnd = mounted.model.getValue().length;
  const start = handoff.start ?? fallbackEnd;
  const end = handoff.end ?? start;
  const startPos = mounted.model.getPositionAt(start);
  const endPos = mounted.model.getPositionAt(end);
  const anchor = handoff.direction === "backward" ? endPos : startPos;
  const active = handoff.direction === "backward" ? startPos : endPos;
  mounted.editor.setSelection({
    selectionStartLineNumber: anchor.lineNumber,
    selectionStartColumn: anchor.column,
    positionLineNumber: active.lineNumber,
    positionColumn: active.column,
  });
  // Monaco was created while the host was hidden. Measure it before checking the viewport.
  mounted.editor.layout();
  mounted.editor.revealPositionInCenterIfOutsideViewport(
    active,
    mounted.monaco.editor.ScrollType.Immediate,
  );
  if (handoff.hadFocus) {
    mounted.editor.focus();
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

type MountResources = {
  stopTheme?: () => void;
  model?: MonacoTextModel;
  editor?: MonacoEditorInstance;
  contentSub?: { readonly dispose: () => void };
};

const disposeMountResources = (resources: MountResources): void => {
  resources.contentSub?.dispose();
  resources.stopTheme?.();
  resources.editor?.dispose();
  resources.model?.dispose();
};

/** Mounts Monaco into host and returns a single dispose handle; cleans up partial resources on error. */
export const mountMonacoInstance = (params: {
  readonly monaco: MonacoApi;
  readonly host: HTMLDivElement;
  readonly latestRef: RefObject<LatestEditorProps>;
  readonly syncingRef: RefObject<boolean>;
}): MountedMonaco => {
  registerEditorCompletions(params.monaco);
  const resources: MountResources = {};
  try {
    resources.stopTheme = subscribeMonacoTheme(params.monaco);
    const latest = params.latestRef.current;
    const languageId = resolveMonacoLanguage(latest.language);
    const model = params.monaco.editor.createModel(latest.value, languageId);
    resources.model = model;
    model.updateOptions({ tabSize: 4, indentSize: 4, insertSpaces: languageId === "python" });

    const editor = createEditorInstance({
      monaco: params.monaco,
      host: params.host,
      model,
      languageId,
      readOnly: latest.readOnly,
      ariaLabel: latest.ariaLabel,
    });
    resources.editor = editor;
    resources.contentSub = editor.onDidChangeModelContent(() => {
      if (!params.syncingRef.current) {
        params.latestRef.current.onChange(model.getValue());
      }
    });

    return {
      monaco: params.monaco,
      editor,
      model,
      dispose: () => {
        disposeMountResources(resources);
      },
    };
  } catch (error) {
    disposeMountResources(resources);
    throw error;
  }
};
