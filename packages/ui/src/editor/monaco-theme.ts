import type { MonacoApi } from "./monaco-loader.ts";

import { normalizeCssColor } from "./css-color.ts";

export const MONACO_THEME_NAME = "bj-theme";

const readTokenHex = (style: CSSStyleDeclaration, token: string): null | string =>
  normalizeCssColor(style.getPropertyValue(`--${token}`));

// A custom property preserves color-mix() as tokens. A color property computes the actual mix.
const readRule2 = (style: CSSStyleDeclaration): null | string => {
  const raw = style.getPropertyValue("--rule2").trim();
  if (!raw.startsWith("color-mix(")) {
    return normalizeCssColor(raw);
  }
  const probe = document.createElement("span");
  probe.hidden = true;
  probe.style.color = "var(--rule2)";
  document.documentElement.append(probe);
  try {
    return normalizeCssColor(getComputedStyle(probe).color);
  } finally {
    probe.remove();
  }
};

const withAlpha = (hex: null | string, alphaHex: string): null | string =>
  hex === null ? null : `${hex.slice(0, 7)}${alphaHex}`;

type ThemeRuleSpec = {
  readonly token: string;
  readonly cssVar: string;
  readonly fontStyle?: string;
};

const TOKEN_RULES: readonly ThemeRuleSpec[] = [
  { token: "", cssVar: "ink" },
  { token: "keyword", cssVar: "thm" },
  { token: "keyword.directive", cssVar: "thm" },
  { token: "type", cssVar: "def" },
  { token: "type.identifier", cssVar: "ink" },
  { token: "string", cssVar: "ex" },
  { token: "string.escape", cssVar: "ex", fontStyle: "bold" },
  { token: "number", cssVar: "prob" },
  { token: "comment", cssVar: "faint", fontStyle: "italic" },
  { token: "delimiter", cssVar: "muted" },
  { token: "operator", cssVar: "muted" },
];

const buildThemeColors = (style: CSSStyleDeclaration): Record<string, string> => {
  const token = (name: string): null | string => readTokenHex(style, name);
  const rule2 = readRule2(style);
  const candidates: Readonly<Record<string, null | string>> = {
    "editor.background": token("card"),
    "editor.foreground": token("ink"),
    "editorLineNumber.foreground": token("faint"),
    "editorLineNumber.activeForeground": token("ink"),
    "editorCursor.foreground": token("org"),
    "editor.selectionBackground": withAlpha(token("def"), "3d"),
    "editor.inactiveSelectionBackground": withAlpha(token("def"), "24"),
    "editor.selectionHighlightBackground": withAlpha(token("def"), "1f"),
    "editor.wordHighlightBackground": withAlpha(token("def"), "1a"),
    "editor.findMatchBackground": withAlpha(token("flash"), "66"),
    "editor.findMatchHighlightBackground": withAlpha(token("flash"), "33"),
    "editor.lineHighlightBackground": withAlpha(token("wash"), "00"),
    "editor.lineHighlightBorder": token("wash"),
    "editorIndentGuide.background1": token("rule"),
    "editorIndentGuide.activeBackground1": rule2,
    "editorBracketMatch.background": withAlpha(token("def"), "1f"),
    "editorBracketMatch.border": withAlpha(token("def"), "66"),
    "editorWhitespace.foreground": rule2,
    "editorWidget.background": token("card"),
    "editorWidget.border": rule2,
    "editorSuggestWidget.background": token("card"),
    "editorSuggestWidget.border": rule2,
    "editorSuggestWidget.foreground": token("ink"),
    "editorSuggestWidget.selectedBackground": token("wash"),
    "editorSuggestWidget.selectedForeground": token("ink"),
    "editorSuggestWidget.highlightForeground": token("def"),
    "editorSuggestWidget.focusHighlightForeground": token("def"),
    "editorHoverWidget.background": token("card"),
    "editorHoverWidget.border": rule2,
    "list.hoverBackground": token("wash"),
    focusBorder: withAlpha(token("def"), "00"),
    "scrollbarSlider.background": withAlpha(token("ink"), "22"),
    "scrollbarSlider.hoverBackground": withAlpha(token("ink"), "33"),
    "scrollbarSlider.activeBackground": withAlpha(token("ink"), "44"),
    "input.background": token("paper"),
    "input.border": rule2,
  };

  const colors: Record<string, string> = {};
  for (const [key, value] of Object.entries(candidates)) {
    if (value !== null) {
      colors[key] = value;
    }
  }
  return colors;
};

const buildTokenRules = (
  style: CSSStyleDeclaration,
): { readonly token: string; readonly foreground: string; readonly fontStyle?: string }[] => {
  const rules: {
    readonly token: string;
    readonly foreground: string;
    readonly fontStyle?: string;
  }[] = [];
  for (const spec of TOKEN_RULES) {
    const hex = readTokenHex(style, spec.cssVar);
    if (hex === null) {
      continue;
    }
    rules.push({
      token: spec.token,
      foreground: hex.slice(1),
      ...(spec.fontStyle !== undefined && { fontStyle: spec.fontStyle }),
    });
  }
  return rules;
};

const isDarkTheme = (): boolean => {
  const root = document.documentElement;
  if (root.dataset["theme"] === "dark" || root.classList.contains("dark")) {
    return true;
  }
  if (root.dataset["theme"] === "light" || root.classList.contains("light")) {
    return false;
  }
  return (
    typeof globalThis.matchMedia === "function" &&
    globalThis.matchMedia("(prefers-color-scheme: dark)").matches
  );
};

/** Rebuilds and activates the Monaco theme from current host CSS custom properties. */
export const applyMonacoTheme = (monaco: MonacoApi): void => {
  if (typeof document === "undefined") {
    return;
  }
  const style = getComputedStyle(document.documentElement);
  monaco.editor.defineTheme(MONACO_THEME_NAME, {
    base: isDarkTheme() ? "vs-dark" : "vs",
    inherit: true,
    rules: buildTokenRules(style),
    colors: buildThemeColors(style),
  });
  monaco.editor.setTheme(MONACO_THEME_NAME);
};

/** Applies the host CSS token theme and keeps Monaco synchronized until disposed. */
export const subscribeMonacoTheme = (monaco: MonacoApi): (() => void) => {
  applyMonacoTheme(monaco);
  if (typeof document === "undefined") {
    return () => undefined;
  }

  const sync = (): void => {
    applyMonacoTheme(monaco);
  };

  const observer = new MutationObserver(sync);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "class", "style"],
  });

  const mediaQuery =
    typeof globalThis.matchMedia === "function"
      ? globalThis.matchMedia("(prefers-color-scheme: dark)")
      : null;
  mediaQuery?.addEventListener("change", sync);

  return () => {
    observer.disconnect();
    mediaQuery?.removeEventListener("change", sync);
  };
};
