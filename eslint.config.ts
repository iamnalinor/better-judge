import type { Linter } from "eslint";

/**
One flat config for the monorepo. Principle: as strict as possible, except where a rule
makes code worse — every such exception is disabled here WITH a reason.
Ported from hse-lecture-notes/web with monorepo paths and package boundaries.
*/
import comments from "@eslint-community/eslint-plugin-eslint-comments/configs";
import eslintReact from "@eslint-react/eslint-plugin";
import eslint from "@eslint/js";
import vitest from "@vitest/eslint-plugin";
import prettier from "eslint-config-prettier";
import { createTypeScriptImportResolver } from "eslint-import-resolver-typescript";
import betterTailwind from "eslint-plugin-better-tailwindcss";
import checkFile from "eslint-plugin-check-file";
import functional from "eslint-plugin-functional";
import { flatConfigs as importX } from "eslint-plugin-import-x";
import perfectionist from "eslint-plugin-perfectionist";
import promise from "eslint-plugin-promise";
import reactHooks from "eslint-plugin-react-hooks";
import regexp from "eslint-plugin-regexp";
import security from "eslint-plugin-security";
import sonarjs from "eslint-plugin-sonarjs";
import unicorn from "eslint-plugin-unicorn";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

/** Fails loudly if a plugin stops shipping a config we rely on (instead of silently linting less). */
const required = <T>(value: T | undefined, name: string): T => {
  if (value === undefined) {
    throw new Error(`Missing ESLint config: ${name}`);
  }
  return value;
};

const TESTS = ["e2e/**/*.ts", "**/*.{test,spec}.{ts,tsx}", "**/tests/support/**/*.{ts,tsx}"];
const REACT = [
  "packages/ui/**/*.{ts,tsx}",
  "packages/app-shell/**/*.{ts,tsx}",
  "apps/**/*.{ts,tsx}",
];
const PACKAGE_ENTRIES = ["packages/*/src/index.ts"];
// Tools require a default export from their config files.
const CONFIG_FILES = [
  "*.config.ts",
  "apps/*/*.config.ts",
  "e2e/**/playwright.config.ts",
  ".dependency-cruiser.mjs",
  "**/*.d.ts",
];
// Shared domain logic: pure and immutable (functional rules apply).
const PURE_LAYERS = [
  "packages/contract/src/**/*.ts",
  "packages/*/src/domain/**/*.ts",
  "apps/*/src/domain/**/*.ts",
];

const RESTRICTED_SYNTAX = [
  {
    message: "Use a union of string literals instead of enum.",
    selector: "TSEnumDeclaration",
  },
  {
    message: "for..in iterates inherited keys; use Object.entries/keys.",
    selector: "ForInStatement",
  },
] as const;

const HTML_BRANDING_DYNAMIC_IMPORT_RULE = {
  selector:
    "ImportExpression > Literal[value=/(?:^|\\/)contract(?:\\/|$)|^\\.\\/index(?:\\.[cm]?[jt]s)?$|(?:^|\\/)statement(?:\\.[cm]?[jt]s)?$/]",
  message:
    "Only a provider HTML sanitizer or the mock provider may dynamically import the HTML branding module.",
} as const;

const MONACO_DYNAMIC_IMPORT_MESSAGE =
  "Dynamic imports of monaco-editor are only allowed inside packages/ui/src/editor/monaco-bundle.ts.";

const MONACO_DYNAMIC_IMPORT_RULES = [
  {
    selector: "ImportExpression > Literal[value=/^monaco-editor(\\/|$)/]",
    message: MONACO_DYNAMIC_IMPORT_MESSAGE,
  },
  {
    selector:
      "ImportExpression[source.type='TemplateLiteral'][source.quasis.0.value.cooked=/^monaco-editor(\\/|$)/]",
    message: MONACO_DYNAMIC_IMPORT_MESSAGE,
  },
] as const;

/** Browsers show the permission prompt only for a call made at once in a click handler. */
const HOST_ACCESS_RULES = [
  {
    selector:
      ":matches(MemberExpression[object.property.name='permissions'], MemberExpression[object.name='permissions'])[property.name='request']",
    message: "Only src/permissions/request-access.ts may call permissions.request.",
  },
  {
    selector:
      "CallExpression[callee.name='requestHostAccess']:not(JSXAttribute[name.name='onClick'] > JSXExpressionContainer > ArrowFunctionExpression > BlockStatement > VariableDeclaration:first-child > VariableDeclarator > CallExpression)",
    message: "requestHostAccess must be the first statement of an onClick handler.",
  },
] as const;

const HTML_BRANDING_ALLOWED = [
  "packages/contract/src/index.ts",
  "packages/provider-*/src/sanitize/sanitize-html.ts",
  // Only removes sample blocks from HTML a provider has already sanitized.
  "packages/adapters/src/hse/examples.ts",
  // Fixed strings written in the tests.
  "packages/adapters/tests/support/fixture-html.ts",
];

export default defineConfig([
  globalIgnores([
    "playwright-report/",
    "test-results/",
    "**/dist/",
    "**/.wxt/",
    ".cache/",
    "coverage/",
  ]),

  // ── Base: JS + TypeScript, type-aware ───────────────────────────────────────
  eslint.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    linterOptions: { reportUnusedDisableDirectives: "error", reportUnusedInlineConfigs: "error" },
    rules: {
      "@typescript-eslint/consistent-type-definitions": ["error", "type"],
      "@typescript-eslint/consistent-type-exports": "error",
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { fixStyle: "inline-type-imports", prefer: "type-imports" },
      ],
      "@typescript-eslint/explicit-module-boundary-types": "error",
      "@typescript-eslint/no-import-type-side-effects": "error",
      "@typescript-eslint/no-misused-promises": [
        "error",
        // `onClick={async () => ...}` is idiomatic React; the promise is handled inside.
        { checksVoidReturn: { attributes: false } },
      ],
      "@typescript-eslint/no-unnecessary-qualifier": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/no-useless-empty-export": "error",
      "@typescript-eslint/prefer-readonly": "error",
      "@typescript-eslint/promise-function-async": "error",
      "@typescript-eslint/require-array-sort-compare": "error",
      "@typescript-eslint/return-await": ["error", "always"],
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      "@typescript-eslint/strict-boolean-expressions": [
        "error",
        { allowNullableObject: false, allowNumber: false, allowString: false },
      ],
      "@typescript-eslint/switch-exhaustiveness-check": [
        "error",
        { considerDefaultExhaustiveForUnions: false, requireDefaultForNonUnion: true },
      ],
      "@typescript-eslint/naming-convention": [
        "error",
        { format: ["PascalCase"], selector: "typeLike" },
        {
          // UPPER_CASE for true constants, PascalCase for React components and zod schemas.
          format: ["camelCase", "UPPER_CASE", "PascalCase"],
          leadingUnderscore: "allow",
          selector: "variable",
        },
      ],
    },
  },

  // ── Core rules: correctness and WPS-style size limits ────────────────────────
  {
    rules: {
      complexity: ["error", 10],
      curly: ["error", "all"],
      eqeqeq: ["error", "always"],
      "max-depth": ["error", 3],
      "max-lines": ["error", { max: 300, skipBlankLines: true, skipComments: true }],
      "max-lines-per-function": ["error", { max: 60, skipBlankLines: true, skipComments: true }],
      "max-nested-callbacks": ["error", 3],
      "max-params": ["error", 3],
      "max-statements": ["error", 15],
      "no-console": "error",
      "no-else-return": ["error", { allowElseIf: false }],
      "no-implicit-coercion": "error",
      "no-param-reassign": ["error", { props: true }],
      "no-restricted-syntax": ["error", ...RESTRICTED_SYNTAX],
      "no-useless-rename": "error",
      "object-shorthand": ["error", "always"],
      "prefer-const": "error",
      "prefer-template": "error",
    },
  },

  // ── Plugins ──────────────────────────────────────────────────────────────────
  unicorn.configs.recommended,
  {
    rules: {
      // File names are enforced by check-file (single source of truth).
      "unicorn/filename-case": "off",
      // null is part of JSON, the DOM and React APIs; banning it forces awkward conversions.
      "unicorn/no-null": "off",
      // Fights conventional short names (props, params, ref, el) — noise, not clarity.
      "unicorn/name-replacements": "off",
      // `() => undefined` is the explicit "ignore" callback; `() => {}` reads like a mistake.
      "unicorn/no-useless-undefined": ["error", { checkArrowFunctionBody: false }],
      // One-line JSDoc (`/** ... */`) is the idiomatic way to document a declaration.
      "unicorn/single-line-block-comment-style": "off",
      // Iterator helpers (`map.keys().every()`, `matchAll().toArray()`) exist only from Safari 18.4 / iOS 18.4,
      // and Vite does not polyfill them: they would throw on older supported Safari/iOS browsers.
      "unicorn/prefer-iterator-helpers": "off",
      "unicorn/prefer-iterator-to-array": "off",
      "unicorn/prefer-iterator-to-array-at-end": "off",
    },
  },

  // Typed as legacy-or-flat; "recommended" is the flat one ("recommended-legacy" is legacy).
  required(sonarjs.configs?.["recommended"], "sonarjs recommended") as Linter.Config,
  {
    rules: {
      "sonarjs/cognitive-complexity": ["error", 10],
      // Duplicated with @typescript-eslint equivalents (which are type-aware).
      "sonarjs/deprecation": "off",
      "sonarjs/no-unused-vars": "off",
      // TODO comments are allowed only with a tracking reference (enforced in review).
      "sonarjs/todo-tag": "off",
    },
  },

  importX.recommended,
  importX.typescript,
  {
    rules: {
      "import-x/consistent-type-specifier-style": "off", // inline style via consistent-type-imports
      "import-x/first": "error",
      "import-x/newline-after-import": "error",
      "import-x/no-cycle": "error",
      "import-x/no-default-export": "error",
      "import-x/no-duplicates": ["error", { "prefer-inline": true }],
      "import-x/no-extraneous-dependencies": "error",
      "import-x/no-mutable-exports": "error",
      "import-x/no-relative-packages": "error",
      "import-x/no-self-import": "error",
      "import-x/no-useless-path-segments": "error",
      // Resolution is TypeScript's job (tsc runs in `bun run lint`); avoids false positives on `bun:*`.
      "import-x/no-unresolved": "off",
    },
    settings: {
      "import-x/resolver-next": [
        createTypeScriptImportResolver({
          noWarnOnMultipleProjects: true,
          project: [
            "tsconfig.json",
            "packages/*/tsconfig.json",
            "apps/*/tsconfig.json",
            "e2e/tsconfig.json",
          ],
        }),
      ],
    },
  },

  {
    plugins: { perfectionist },
    rules: {
      "perfectionist/sort-exports": "error",
      "perfectionist/sort-heritage-clauses": "error",
      "perfectionist/sort-imports": [
        "error",
        { internalPattern: ["^@better-judge/"], newlinesBetween: 1 },
      ],
      "perfectionist/sort-intersection-types": "error",
      "perfectionist/sort-jsx-props": "error",
      "perfectionist/sort-named-exports": "error",
      "perfectionist/sort-named-imports": "error",
      "perfectionist/sort-union-types": "error",
      // NOT enabled: sort-objects / sort-object-types / sort-interfaces / sort-classes.
      // They destroy meaningful order (id first, table columns, config sections).
    },
    settings: { perfectionist: { ignoreCase: true, type: "natural" } },
  },

  {
    plugins: { "check-file": checkFile },
    rules: {
      "check-file/filename-naming-convention": [
        "error",
        { "**/*.{ts,tsx}": "KEBAB_CASE" },
        { ignoreMiddleExtensions: true },
      ],
      "check-file/folder-naming-convention": [
        "error",
        { "{packages,apps}/*/src/**/": "KEBAB_CASE", "e2e/**/": "KEBAB_CASE" },
      ],
      "check-file/no-index": "error",
    },
  },
  {
    // Workspace packages expose `src/index.ts` as their published entry point.
    files: PACKAGE_ENTRIES,
    rules: {
      "check-file/no-index": "off",
    },
  },

  promise.configs["flat/recommended"],
  {
    rules: {
      "promise/always-return": "off", // async/await style: .then chains are banned below anyway
      "promise/prefer-await-to-callbacks": "error",
      "promise/prefer-await-to-then": ["error", { strict: true }],
    },
  },

  regexp.configs["flat/recommended"],

  security.configs.recommended,
  {
    rules: {
      // Flags every obj[key] — pure noise in type-checked code (keys are typed unions).
      "security/detect-object-injection": "off",
    },
  },

  comments.recommended,
  {
    rules: {
      "@eslint-community/eslint-comments/no-unlimited-disable": "error",
      "@eslint-community/eslint-comments/require-description": ["error", { ignore: [] }],
    },
  },

  // ── Domain logic is pure and immutable ───────────────────────────────────────
  {
    files: PURE_LAYERS,
    ignores: TESTS,
    plugins: { functional },
    rules: {
      "functional/immutable-data": ["error", { ignoreClasses: true }],
      "functional/no-classes": "error",
      "functional/no-let": "error",
      "functional/no-this-expressions": "error",
      "functional/no-throw-statements": "error",
      "functional/prefer-property-signatures": "error",
      "functional/readonly-type": ["error", "keyword"],
    },
  },

  {
    files: ["**/*.{ts,tsx,js,jsx,mts,mjs,cts,cjs}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...RESTRICTED_SYNTAX,
        HTML_BRANDING_DYNAMIC_IMPORT_RULE,
        ...MONACO_DYNAMIC_IMPORT_RULES,
      ],
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^monaco-editor(?:/|$)",
              allowTypeImports: true,
              message:
                "Static runtime imports of monaco-editor are forbidden; load Monaco dynamically via monaco-loader.ts.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["**/*.{ts,tsx,js,jsx,mts,mjs,cts,cjs}"],
    // The contract entry point re-exports the constructor for trusted consumers.
    ignores: HTML_BRANDING_ALLOWED,
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex:
                "(^|/)contract(/|$)|^\\./index(\\.[cm]?[jt]s)?$|(^|/)statement(\\.[cm]?[jt]s)?$",
              importNames: ["assumeSanitizedHtml"],
              message: "Only the files in HTML_BRANDING_ALLOWED may brand HTML as sanitized.",
            },
          ],
        },
      ],
    },
  },
  {
    // Provider HTML sanitizers, mock provider, and contract index may dynamically import the branding module.
    files: HTML_BRANDING_ALLOWED,
    rules: {
      "no-restricted-syntax": ["error", ...RESTRICTED_SYNTAX, ...MONACO_DYNAMIC_IMPORT_RULES],
    },
  },
  {
    // Removing these exported types breaks isolatedDeclarations in the package builds (TS9010).
    files: [
      "packages/runner/src/protocol.ts",
      "packages/ui/src/i18n/messages.ts",
      "packages/ui/src/kit/feedback/error-panel.tsx",
      "packages/ui/src/kit/primitives/icons.tsx",
      "packages/ui/src/screens/workspace/language-detect.ts",
    ],
    rules: { "@typescript-eslint/no-unnecessary-type-annotations": "off" },
  },
  {
    // Only monaco-bundle.ts may dynamically import monaco-editor modules.
    files: ["packages/ui/src/editor/monaco-bundle.ts"],
    rules: {
      "no-restricted-syntax": ["error", ...RESTRICTED_SYNTAX, HTML_BRANDING_DYNAMIC_IMPORT_RULE],
    },
  },

  {
    files: ["apps/extension/src/**/*.{ts,tsx}"],
    ignores: ["apps/extension/src/permissions/request-access.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...RESTRICTED_SYNTAX,
        HTML_BRANDING_DYNAMIC_IMPORT_RULE,
        ...MONACO_DYNAMIC_IMPORT_RULES,
        ...HOST_ACCESS_RULES,
      ],
    },
  },

  // ── Dev scripts own stdout/stderr and the exit code ──────────────────────────
  {
    files: ["scripts/**", "apps/*/scripts/**", "packages/better-judge/scripts/**"],
    rules: {
      "no-console": "off",
      "unicorn/no-process-exit": "off",
      "security/detect-non-literal-fs-filename": "off",
    },
  },

  {
    files: ["packages/better-judge/scripts/**"],
    rules: {
      // Packaging scripts use the shared TypeScript toolchain from the workspace root.
      "import-x/no-extraneous-dependencies": ["error", { packageDir: [import.meta.dirname] }],
    },
  },

  // ── React ────────────────────────────────────────────────────────────────────
  {
    ...eslintReact.configs["strict-type-checked"],
    files: REACT,
  },
  {
    ...reactHooks.configs.flat["recommended-latest"],
    files: REACT,
  },
  {
    files: REACT,
    rules: {
      // JSX components: the inferred return type (JSX.Element) is noise.
      "@typescript-eslint/explicit-module-boundary-types": "off",
      // `useContext` is fine: the Context objects here are read in hooks, not conditionally.
      "@eslint-react/no-use-context": "off",
      // React 19's ReactNode includes Promise, so this rule would "fix" components that
      // return children into `async` components — which breaks them.
      "@typescript-eslint/promise-function-async": "off",
      "max-lines-per-function": ["error", { max: 80, skipBlankLines: true, skipComments: true }],
    },
  },

  // ── Tailwind v4 classes (packages/ui, packages/app-shell and apps/*) ────────────────────────
  {
    files: REACT,
    plugins: { "better-tailwindcss": betterTailwind },
    rules: {
      ...betterTailwind.configs["recommended-error"].rules,
      "better-tailwindcss/enforce-consistent-line-wrapping": "off",
      // The port retains the prototype's unlayered CSS. This rule discovers classes in
      // @layer components only, so list the unlayered selectors used in JSX.
      "better-tailwindcss/no-unknown-classes": [
        "error",
        {
          detectComponentClasses: true,
          ignore: [
            "^math-inline$",
            // The demo window of the welcome page has its own stylesheet.
            "^wd(-[a-z]+)*$",
            "^(arrive|captcha-card|captcha-title|captcha-x|check-draw|ej-autofill-input|fade-in|flash|hov|list-full|list-pane|list-rail|modal-backdrop|modal-dialog|modal-slot|moon|nav-pill|note|ok-ring|pno|pop|press|prim|quiet|row|spin|splitter|splitter-dots|splitter-line|splitter-pill|sun|theme-icon|tind|toast|ts|ts-box|ts-foot|verdict-detail)$",
          ],
        },
      ],
    },
    settings: {
      "better-tailwindcss": { entryPoint: "apps/mock/src/styles.css" },
    },
  },

  // ── Tests ────────────────────────────────────────────────────────────────────
  {
    files: TESTS,
    rules: {
      // describe/test callbacks are long and nested by design; tests favour DAMP over DRY.
      "max-lines-per-function": "off",
      "max-lines": "off",
      "max-nested-callbacks": ["error", 5],
      "max-statements": "off",
      "sonarjs/no-duplicate-string": "off",
      "unicorn/no-await-expression-member": "off",
      "@typescript-eslint/explicit-module-boundary-types": "off",
      "sonarjs/no-nested-functions": "off",
      // Shared test tooling lives in the workspace root devDependencies.
      "import-x/no-extraneous-dependencies": ["error", { packageDir: [import.meta.dirname] }],
    },
  },
  {
    files: ["packages/ui/tests/**/*.{ts,tsx}"],
    rules: {
      // UI tests also import package-local devDependencies (react-router, @tanstack/react-query).
      "import-x/no-extraneous-dependencies": [
        "error",
        { packageDir: [import.meta.dirname, "packages/ui"] },
      ],
    },
  },
  {
    ...vitest.configs.recommended,
    files: ["{packages,apps}/**/*.{test,spec}.{ts,tsx}"],
  },

  // ── Config files ─────────────────────────────────────────────────────────────
  {
    files: CONFIG_FILES,
    rules: {
      "import-x/no-default-export": "off",
      // A config file is one `export default defineConfig(...)` call by design.
      "unicorn/no-top-level-side-effects": "off",
      // Tool configs are declarative lists; several plugins ship without type definitions.
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "import-x/no-named-as-default-member": "off",
      "max-lines": "off",
    },
  },

  // Turns off purely stylistic rules that would fight the formatter (Biome).
  prettier,

  // ...but it also turns off these "special" rules, which do not conflict with Biome
  // (Biome never adds or removes braces, and we always use semicolons).
  {
    rules: {
      curly: ["error", "all"],
      "no-unexpected-multiline": "error",
    },
  },
  {
    files: ["packages/{contract,provider-ejudge}/**/*.{ts,tsx}"],
    rules: {
      "padding-line-between-statements": [
        "error",
        { blankLine: "always", prev: "block-like", next: "block-like" },
        // The layout rule separates function bodies (including exports and callbacks assigned to const).
        // Adjacent control-flow statements within a function keep their existing grouping.
        {
          blankLine: "any",
          prev: ["if", "for", "while", "do", "try", "switch", "block"],
          next: "*",
        },
        {
          blankLine: "any",
          prev: "*",
          next: ["if", "for", "while", "do", "try", "switch", "block"],
        },
      ],
    },
  },
]);
