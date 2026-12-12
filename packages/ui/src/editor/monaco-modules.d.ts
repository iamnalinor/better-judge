declare module "monaco-editor/editor/editor.worker.js?worker" {
  const EditorWorker: new (options?: { readonly name?: string }) => Worker;
  export default EditorWorker;
}

declare module "monaco-editor/editor/contrib/suggest/browser/suggestController.js" {}
