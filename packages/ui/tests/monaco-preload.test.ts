import { afterEach, describe, expect, it, vi } from "vitest";

const MONACO_FEATURE_MODULES = [
  "monaco-editor/features/codeEditor/register.js",
  "monaco-editor/features/codicon/register.js",
  "monaco-editor/features/bracketMatching/register.js",
  "monaco-editor/features/clipboard/register.js",
  "monaco-editor/features/comment/register.js",
  "monaco-editor/features/cursorUndo/register.js",
  "monaco-editor/features/find/register.js",
  "monaco-editor/features/hover/register.js",
  "monaco-editor/features/indentation/register.js",
  "monaco-editor/features/lineSelection/register.js",
  "monaco-editor/features/linesOperations/register.js",
  "monaco-editor/features/multicursor/register.js",
  "monaco-editor/features/parameterHints/register.js",
  "monaco-editor/features/smartSelect/register.js",
  "monaco-editor/features/snippet/register.js",
  "monaco-editor/features/suggest/register.js",
  "monaco-editor/editor/contrib/suggest/browser/suggestController.js",
  "monaco-editor/features/toggleTabFocusMode/register.js",
  "monaco-editor/features/tokenization/register.js",
  "monaco-editor/features/wordHighlighter/register.js",
  "monaco-editor/features/wordOperations/register.js",
  "monaco-editor/languages/definitions/cpp/register.js",
  "monaco-editor/languages/definitions/python/register.js",
] as const;

class FakeWorker {
  readonly options: WorkerOptions;

  constructor(options: WorkerOptions) {
    this.options = options;
  }
}

const stubMonacoImports = (options: {
  readonly onApiImport: () => Record<string, unknown>;
}): void => {
  vi.doMock("monaco-editor/editor/editor.worker.js?worker", () => ({
    default: FakeWorker,
  }));
  for (const id of MONACO_FEATURE_MODULES) {
    vi.doMock(id, () => ({}));
  }
  vi.doMock("monaco-editor/editor/editor.api.js", () => options.onApiImport());
};

describe("preloadMonaco", () => {
  afterEach(() => {
    vi.resetModules();
    vi.doUnmock("react");
    Reflect.deleteProperty(globalThis, "MonacoEnvironment");
  });

  it("is idempotent across repeated preloadMonaco and loadMonaco calls and never imports React", async () => {
    vi.resetModules();
    // Guard that @better-judge/ui/monaco-preload has zero dependency on React.
    vi.doMock("react", () => {
      throw new Error("monaco-preload must not import React");
    });

    const apiSpy = vi.fn(() => ({ editor: {}, languages: {} }));
    stubMonacoImports({ onApiImport: apiSpy });

    const { preloadMonaco } = await import("@better-judge/ui/monaco-preload");
    const { loadMonaco } = await import("../src/editor/monaco-loader.ts");

    preloadMonaco();
    preloadMonaco();
    preloadMonaco();
    const [first, second] = await Promise.all([loadMonaco(), loadMonaco()]);

    expect(first).toBe(second);
    expect(apiSpy).toHaveBeenCalledTimes(1);
    expect(globalThis.MonacoEnvironment?.getWorker?.("editor", "cpp")).toEqual(
      new FakeWorker({ name: "cpp" }),
    );
  });

  it("clears cached failure so a subsequent loadMonaco retries", async () => {
    vi.resetModules();
    let attempt = 0;
    const apiSpy = vi.fn(() => {
      attempt += 1;
      if (attempt === 1) {
        throw new Error("network hiccup");
      }
      return { editor: {}, languages: {} };
    });
    stubMonacoImports({ onApiImport: apiSpy });

    const { preloadMonaco } = await import("@better-judge/ui/monaco-preload");
    const { loadMonaco } = await import("../src/editor/monaco-loader.ts");

    preloadMonaco();
    await expect(loadMonaco()).rejects.toThrow();
    expect(apiSpy).toHaveBeenCalledTimes(1);

    const recovered = await loadMonaco();
    expect(recovered).toBeDefined();
    expect(apiSpy).toHaveBeenCalledTimes(2);
  });
});

describe("resolveMonacoLanguage", () => {
  it("maps known languages and falls back to plaintext for unknown or Object.prototype keys", async () => {
    const { resolveMonacoLanguage } = await import("../src/editor/monaco-loader.ts");

    expect(resolveMonacoLanguage("c")).toBe("c");
    expect(resolveMonacoLanguage("cpp")).toBe("cpp");
    expect(resolveMonacoLanguage(" C++ ")).toBe("cpp");
    expect(resolveMonacoLanguage("py")).toBe("python");
    expect(resolveMonacoLanguage("Python")).toBe("python");
    expect(resolveMonacoLanguage("rust")).toBe("plaintext");
    expect(resolveMonacoLanguage("constructor")).toBe("plaintext");
    expect(resolveMonacoLanguage("__proto__")).toBe("plaintext");
    expect(resolveMonacoLanguage("toString")).toBe("plaintext");
    expect(resolveMonacoLanguage("hasOwnProperty")).toBe("plaintext");
  });
});
