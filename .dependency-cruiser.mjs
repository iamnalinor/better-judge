/**
Architecture as code. `bun run lint:arch` fails when a dependency crosses a package boundary.

  contract        <- provider-ejudge, transport-*, adapters, auth, runner, ui
  ui              !-> auth, provider-*, transport-*, adapters, runner (only contract types)
  runner          !-> auth, provider-*, transport-*, ui
  provider-ejudge !-> react, ui, auth
  apps/*          -> compose everything; packages must not import apps or e2e
*/
import { builtinModules } from "node:module";

import rootPackage from "./package.json" with { type: "json" };

const testSources = ["[.](?:test|spec)[.]tsx?$", "/tests/", "^e2e/"];
const sharedToolingSources = [...testSources, "^packages/better-judge/scripts/"];
const sharedTestDependencies = Object.keys(rootPackage.devDependencies).map(
  (name) => `(?:^|/)node_modules/${RegExp.escape(name)}(?:/|$)`,
);

/** @type {import("dependency-cruiser").IConfiguration} */
const config = {
  forbidden: [
    {
      name: "contract-must-not-import-other-packages",
      comment:
        "contract is the leaf domain package and must not depend on any other workspace package.",
      severity: "error",
      from: { path: "^packages/contract/" },
      to: {
        path: "(?:^packages/(?!contract/)|(?:^|/)@better-judge/(?!contract(?:/|$)))",
      },
    },
    {
      name: "ui-must-not-import-providers",
      comment:
        "ui must stay provider-agnostic and depend only on contract (no auth, providers, transports, adapters, or runner).",
      severity: "error",
      from: { path: "^packages/ui/" },
      to: {
        path: "(?:^packages/|(?:^|/)@better-judge/)(?:auth|provider-[^/]+|transport-[^/]+|adapters|runner)(?:/|$)",
      },
    },
    {
      name: "ui-core-must-not-import-react-router",
      comment:
        "The main @better-judge/ui entry must stay router-agnostic; only the @better-judge/ui/react-router subpath may import react-router.",
      severity: "error",
      from: {
        path: "^packages/ui/src/",
        pathNot: ["^packages/ui/src/react-router(?:[.]ts|/)"],
      },
      to: {
        path: "(?:^|/)node_modules/react-router(?:/|$)|^react-router(?:/|$)|^packages/ui/src/react-router(?:[.]ts|/)",
      },
    },
    {
      name: "runner-must-not-import-auth-or-providers",
      comment:
        "runner executes untrusted user code and must not import auth, providers, transports, or ui.",
      severity: "error",
      from: { path: "^packages/runner/" },
      to: {
        path: "(?:^packages/|(?:^|/)@better-judge/)(?:auth|provider-[^/]+|transport-[^/]+|ui)(?:/|$)",
      },
    },
    {
      name: "provider-ejudge-must-not-import-ui-or-auth",
      comment:
        "provider-ejudge is a headless protocol client and must not import react, ui, or auth.",
      severity: "error",
      from: { path: "^packages/provider-ejudge/" },
      to: {
        path: "(?:^packages/|(?:^|/)@better-judge/)(?:ui|auth)(?:/|$)|(?:^|/)node_modules/react(?:-dom)?(?:/|$)|^react(?:-dom)?(?:/|$)",
      },
    },
    {
      name: "packages-must-not-import-apps",
      comment: "Reusable packages must never import apps or e2e suites.",
      severity: "error",
      from: { path: "^packages/" },
      to: {
        path: "^(?:apps|e2e)/|(?:^|/)@better-judge/(?:mock|extension|e2e)(?:/|$)",
      },
    },
    {
      name: "no-cross-package-relative-imports",
      comment: "Cross-package imports must go through `@better-judge/*`, never relative paths.",
      severity: "error",
      from: { path: "^(packages|apps)/([^/]+)/" },
      to: {
        path: "^(packages|apps)/",
        pathNot: "^$1/$2/",
        dependencyTypes: ["local"],
        dependencyTypesNot: ["aliased", "aliased-workspace"],
      },
    },
    {
      name: "no-e2e-relative-package-imports",
      comment: "e2e tests must import packages through `@better-judge/*`, never relative paths.",
      severity: "error",
      from: { path: "^e2e/" },
      to: {
        path: "^(packages|apps)/",
        dependencyTypes: ["local"],
        dependencyTypesNot: ["aliased", "aliased-workspace"],
      },
    },

    {
      name: "no-circular",
      severity: "error",
      from: {},
      to: { circular: true },
    },
    {
      name: "no-orphans",
      comment: "Unreachable module: delete it or import it.",
      severity: "error",
      from: {
        orphan: true,
        pathNot: [
          "(^|/)[.][^/]+[.](?:js|cjs|mjs|ts)$",
          "[.]d[.]ts$",
          "[.]config[.](ts|js)$",
          "^scripts/",
          "^apps/[^/]+/scripts/",
          "^apps/[^/]+/src/main[.]tsx$",
          "^packages/[^/]+/src/index[.]ts$", // library package public entry point
          "^packages/ui/src/(?:react-router|monaco-preload)[.]ts$", // library package subpath entry points
          "^packages/[^/]+/dist/", // compiled output, not authored source
          "^apps/[^/]+/dist/", // compiled output, not authored source
        ],
      },
      to: {},
    },
    {
      name: "not-to-test",
      comment: "Production code must not depend on tests or test fixtures.",
      severity: "error",
      from: { pathNot: ["[.](?:test|spec)[.]tsx?$", "^e2e/", "/tests/"] },
      to: { path: "[.](?:test|spec)[.]tsx?$|^e2e/|/tests/" },
    },
    {
      name: "not-to-dev-dep",
      comment: "Production code must not import devDependencies.",
      severity: "error",
      from: {
        path: "^(?:packages|apps)/[^/]+/src/",
        pathNot: ["[.](?:test|spec)[.]tsx?$"],
      },
      to: {
        dependencyTypes: ["npm-dev"],
        dependencyTypesNot: ["type-only", "npm", "npm-peer"],
        pathNot: ["node_modules/@types/"],
      },
    },
    {
      name: "not-to-unresolvable",
      severity: "error",
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: "no-non-package-json",
      comment: "Every imported package must be declared in the importing workspace's package.json.",
      severity: "error",
      from: { pathNot: sharedToolingSources },
      to: { dependencyTypes: ["npm-no-pkg", "npm-unknown"] },
    },
    {
      name: "tests-must-declare-dependencies",
      comment:
        "Tests and tooling scripts may use workspace dependencies and tooling declared at the root.",
      severity: "error",
      from: { path: sharedToolingSources },
      to: {
        dependencyTypes: ["npm-no-pkg", "npm-unknown"],
        pathNot: sharedTestDependencies,
      },
    },
  ],
  options: {
    builtInModules: {
      add: [],
      override: [...builtinModules, "bun", "bun:test"],
    },
    doNotFollow: { path: ["node_modules", "^(?:packages|apps)/[^/]+/dist/"] },
    exclude: { path: ["^dist/", "^coverage/", "[.]d[.]ts$"] },
    tsConfig: { fileName: "tsconfig.json" },
    tsPreCompilationDeps: true,
    combinedDependencies: false,
    enhancedResolveOptions: {
      conditionNames: ["import", "require", "node", "default"],
      exportsFields: ["exports"],
      extensions: [".ts", ".tsx", ".js", ".mjs", ".cjs", ".json"],
      mainFields: ["module", "main"],
    },
  },
};

export default config;
