import type * as MonacoNamespace from "monaco-editor/editor.js";

const configureMonacoWorker = async (): Promise<void> => {
  const existing = globalThis.MonacoEnvironment;
  if (existing?.getWorker !== undefined || existing?.getWorkerUrl !== undefined) {
    return;
  }
  // Vite bundles the worker and its relative ESM imports cleanly from node_modules when
  // @better-judge/ui is excluded from optimizeDeps; bare new URL(..., import.meta.url) fails in dist.
  const workerModule = await import("monaco-editor/editor/editor.worker.js?worker");
  const EditorWorker = workerModule.default;
  Reflect.set(globalThis, "MonacoEnvironment", {
    ...existing,
    getWorker: (_workerId: string, label: string): Worker => new EditorWorker({ name: label }),
  });
};

const importEditorFeatures = async (): Promise<void> => {
  await Promise.all([
    import("monaco-editor/features/codeEditor/register.js"),
    import("monaco-editor/features/codicon/register.js"),
    import("monaco-editor/features/bracketMatching/register.js"),
    import("monaco-editor/features/caretOperations/register.js"),
    import("monaco-editor/features/clipboard/register.js"),
    import("monaco-editor/features/comment/register.js"),
    import("monaco-editor/features/cursorUndo/register.js"),
    import("monaco-editor/features/find/register.js"),
    import("monaco-editor/features/hover/register.js"),
    import("monaco-editor/features/indentation/register.js"),
    import("monaco-editor/features/lineSelection/register.js"),
    import("monaco-editor/features/linesOperations/register.js"),
    import("monaco-editor/features/multicursor/register.js"),
    import("monaco-editor/features/parameterHints/register.js"),
    import("monaco-editor/features/smartSelect/register.js"),
    import("monaco-editor/features/snippet/register.js"),
    import("monaco-editor/features/suggest/register.js"),
    import("monaco-editor/editor/contrib/suggest/browser/suggestController.js"),
    import("monaco-editor/features/toggleTabFocusMode/register.js"),
    import("monaco-editor/features/tokenization/register.js"),
    import("monaco-editor/features/wordHighlighter/register.js"),
    import("monaco-editor/features/wordOperations/register.js"),
  ]);
};

const importLanguageGrammars = async (): Promise<void> => {
  await Promise.all([
    import("monaco-editor/languages/definitions/cpp/register.js"),
    import("monaco-editor/languages/definitions/python/register.js"),
  ]);
};

// Keep the Monaco imports and their Vite preload metadata behind one dynamic entry.
export const importMonacoBundle = async (): Promise<typeof MonacoNamespace> => {
  await configureMonacoWorker();
  const [api] = await Promise.all([
    import("monaco-editor/editor/editor.api.js"),
    importEditorFeatures(),
    importLanguageGrammars(),
  ]);
  return api;
};
