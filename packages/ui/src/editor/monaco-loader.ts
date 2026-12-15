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

const loaderCache: { promise: null | Promise<MonacoApi> } = { promise: null };

const importMonaco = async (): Promise<MonacoApi> => {
  try {
    const { importMonacoBundle } = await import("./monaco-bundle.ts");
    return await importMonacoBundle();
  } catch (error) {
    loaderCache.promise = null;
    throw error;
  }
};

/** Loads the minimal Monaco editor bundle (core + C/C++/Python grammars) once on demand. */
export const loadMonaco = (): Promise<MonacoApi> => {
  loaderCache.promise ??= importMonaco();
  return loaderCache.promise;
};

const triggerPreload = async (): Promise<void> => {
  try {
    await loadMonaco();
  } catch {
    // The shared loader clears failed attempts so mounting the editor can retry.
  }
};

/** Idempotently starts loading the Monaco chunk ahead of editor mount without importing React. */
export const preloadMonaco = (): void => {
  void triggerPreload();
};
