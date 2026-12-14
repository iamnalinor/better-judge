import assert from "node:assert/strict";
import { isBuiltin } from "node:module";
import path from "node:path";
import ts from "typescript";

import { packageManifest as manifest } from "./package-manifest.ts";

const declaredDependencies = new Set([
  ...Object.keys(manifest.dependencies),
  ...Object.keys(manifest.peerDependencies),
]);

const assertExternal = (fileName: string, file: string): void => {
  if (fileName.startsWith("@better-judge/") || fileName.startsWith("workspace:")) {
    throw new Error(`Workspace import ${fileName} in ${file}`);
  }
  const name = fileName
    .split("/")
    .slice(0, fileName.startsWith("@") ? 2 : 1)
    .join("/");
  assert.ok(declaredDependencies.has(name), `Undeclared external ${fileName} in ${file}`);
};

export const assertModuleImports = (
  file: string,
  contents: string,
  files: ReadonlySet<string>,
): void => {
  for (const { fileName } of ts.preProcessFile(contents, true, true).importedFiles) {
    if (fileName.startsWith(".")) {
      // The tsc checks handle declaration specifiers using TypeScript's extension substitution.
      if (!file.endsWith(".d.ts")) {
        const target = path.normalize(path.join(path.dirname(file), fileName));
        assert.ok(files.has(target), `Missing local runtime import ${fileName} in ${file}`);
      }
    } else if (!isBuiltin(fileName)) {
      assertExternal(fileName, file);
    }
  }
};
