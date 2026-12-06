import type * as MonacoNamespace from "monaco-editor/editor.js";

export type MonacoApi = typeof MonacoNamespace;
export type MonacoEditorInstance = ReturnType<MonacoApi["editor"]["create"]>;
export type MonacoTextModel = ReturnType<MonacoApi["editor"]["createModel"]>;
export type MonacoLanguageId = "c" | "cpp" | "plaintext" | "python";

const LANGUAGE_MAP: ReadonlyMap<string, MonacoLanguageId> = new Map<string, MonacoLanguageId>([
  ["c", "c"],
  ["cpp", "cpp"],
  ["c++", "cpp"],
  ["py", "python"],
  ["python", "python"],
]);

/** Maps a contest language family or short name to a registered Monaco language id. */
export const resolveMonacoLanguage = (language: string): MonacoLanguageId =>
  LANGUAGE_MAP.get(language.trim().toLowerCase()) ?? "plaintext";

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

const loaderCache: { promise: null | Promise<MonacoApi> } = { promise: null };

const importMonacoBundle = async (): Promise<MonacoApi> => {
  try {
    await configureMonacoWorker();
    const [api] = await Promise.all([
      import("monaco-editor/editor/editor.api.js"),
      importEditorFeatures(),
      importLanguageGrammars(),
    ]);
    return api;
  } catch (error) {
    loaderCache.promise = null;
    throw error;
  }
};

/** Loads the minimal Monaco editor bundle (core + C/C++/Python grammars) once on demand. */
export const loadMonaco = (): Promise<MonacoApi> => {
  loaderCache.promise ??= importMonacoBundle();
  return loaderCache.promise;
};

const triggerPreload = async (): Promise<void> => {
  try {
    await loadMonaco();
  } catch {
    // Best-effort preload: reset the cache so mounting CodeEditor retries and surfaces any error.
    loaderCache.promise = null;
  }
};

/** Idempotently starts loading the Monaco chunk ahead of editor mount without importing React. */
export const preloadMonaco = (): void => {
  void triggerPreload();
};
