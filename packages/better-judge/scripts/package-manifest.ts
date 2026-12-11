import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

import manifest from "../package.json" with { type: "json" };

const workspaceSchema = z.object({
  dependencies: z.record(z.string(), z.string()).optional(),
});

export const bundledWorkspaces = new Set(
  Object.keys(manifest.exports).map((subpath) => {
    const name = subpath.split("/", 2)[1];
    if (name === undefined || name === "") {
      throw new Error("Expected a workspace name in every export subpath.");
    }
    return name;
  }),
);

const isBundled = (name: string, version: string): boolean => {
  const scope = "@better-judge/";
  if (name.startsWith(scope) && bundledWorkspaces.has(name.slice(scope.length))) {
    return true;
  }
  if (name.startsWith(scope) || version.startsWith("workspace:")) {
    throw new Error(`Unbundled workspace dependency: ${name}`);
  }
  return false;
};

export const runtimeDependencies = (
  workspaces: readonly Readonly<Record<string, string>>[],
): Record<string, string> => {
  const versions = new Map<string, string>();
  for (const dependencies of workspaces) {
    for (const [name, version] of Object.entries(dependencies)) {
      if (isBundled(name, version)) {
        continue;
      }
      const previous = versions.get(name);
      if (previous !== undefined && previous !== version) {
        throw new Error(`Conflicting versions of ${name}: ${previous} and ${version}`);
      }
      versions.set(name, version);
    }
  }
  return Object.fromEntries(versions);
};

// The UI workspace has a no-op preload stub until the real Monaco loader lands.
export const packageExports = (
  version: string,
  dependencies: Readonly<Record<string, string>>,
): Record<string, string | { default: string; types: string }> => {
  if (Object.hasOwn(dependencies, "monaco-editor")) {
    return {
      ...manifest.exports,
      "./ui/monaco-preload": {
        types: "./dist/ui/monaco-preload.d.ts",
        default: "./dist/ui/monaco-preload.js",
      },
    };
  }
  if (/-alpha(?:[.-]|$)/iu.test(version)) {
    throw new Error("Cannot package an alpha without ./ui/monaco-preload.");
  }
  return manifest.exports;
};

const dependencies = runtimeDependencies([
  manifest.dependencies,
  ...Array.from(bundledWorkspaces, (name) => {
    const file = path.join(import.meta.dirname, "../..", name, "package.json");
    return workspaceSchema.parse(JSON.parse(readFileSync(file, "utf8"))).dependencies ?? {};
  }),
]);

export const packageManifest = {
  ...manifest,
  dependencies,
  exports: packageExports(manifest.version, dependencies),
};
