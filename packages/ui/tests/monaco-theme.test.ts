import { afterEach, describe, expect, it, vi } from "vitest";

import { normalizeCssColor } from "../src/editor/css-color.ts";
import { applyMonacoTheme } from "../src/editor/monaco-theme.ts";
import { createFakeMonaco } from "./support/mock-monaco.ts";

const HEX_COLOR_RE = /^#[\da-f]{6}$|^#[\da-f]{8}$/;
const TOKEN_FOREGROUND_RE = /^[\da-f]{6}$|^[\da-f]{8}$/;

/** Exact oklch() token values copied from packages/ui/src/tokens.example.css (:root). */
const LIGHT_TOKENS: Readonly<Record<string, string>> = {
  "--paper": "oklch(98.45% 0.0026 106.45)",
  "--card": "oklch(100% 0 0)",
  "--ink": "oklch(22.73% 0.0038 286.09)",
  "--muted": "oklch(48.69% 0.0063 286.16)",
  "--faint": "oklch(52.95% 0.0077 286.13)",
  "--rule": "oklch(91.8% 0.004 106.48)",
  "--rule2": "oklch(78.46% 0.0056 106.53)",
  "--wash": "oklch(95.73% 0.004 106.47)",
  "--def": "oklch(47.15% 0.1356 260.27)",
  "--thm": "oklch(51.93% 0.1272 49.02)",
  "--ex": "oklch(50.17% 0.0894 158.21)",
  "--prob": "oklch(46.69% 0.12 293.32)",
  "--org": "oklch(61.95% 0.1496 57.16)",
  "--flash": "oklch(75.76% 0.1444 88.3)",
};

/** Exact oklch() token values copied from packages/ui/src/tokens.example.css (:root[data-theme="dark"]). */
const DARK_TOKENS: Readonly<Record<string, string>> = {
  "--paper": "oklch(19.17% 0.002 286.21)",
  "--card": "oklch(22.73% 0.0038 286.09)",
  "--ink": "oklch(94.37% 0.0027 286.35)",
  "--muted": "oklch(71.7% 0.0072 286.22)",
  "--faint": "oklch(64.83% 0.0073 286.19)",
  "--rule": "oklch(29.39% 0.0036 286.18)",
  "--rule2": "oklch(40.27% 0.005 286.17)",
  "--wash": "oklch(25.7% 0.0037 286.14)",
  "--def": "oklch(76.94% 0.0973 257.8)",
  "--thm": "oklch(76.77% 0.103 58.16)",
  "--ex": "oklch(76.87% 0.0977 157.93)",
  "--prob": "oklch(76.33% 0.0921 297.08)",
  "--org": "oklch(76.46% 0.1296 68.54)",
  "--flash": "oklch(83.58% 0.1285 91.31)",
};

const applyCssVars = (vars: Readonly<Record<string, string>>): void => {
  for (const [name, value] of Object.entries(vars)) {
    document.documentElement.style.setProperty(name, value);
  }
};

describe("normalizeCssColor", () => {
  it("converts #hex, rgb()/rgba(), and oklch() colors to Monaco hex strings", () => {
    expect(normalizeCssColor("#fff")).toBe("#ffffff");
    expect(normalizeCssColor("#0f8c")).toBe("#00ff88cc");
    expect(normalizeCssColor("#1A2b3C")).toBe("#1a2b3c");
    expect(normalizeCssColor("#1A2b3C80")).toBe("#1a2b3c80");

    expect(normalizeCssColor("rgb(255, 0, 128)")).toBe("#ff0080");
    expect(normalizeCssColor("rgba(255, 0, 128, 0.5)")).toBe("#ff008080");
    expect(normalizeCssColor("rgb(100% 0% 50% / 50%)")).toBe("#ff008080");

    expect(normalizeCssColor("oklch(100% 0 0)")).toBe("#ffffff");
    expect(normalizeCssColor("oklch(0% 0 0)")).toBe("#000000");
    expect(normalizeCssColor("oklch(22.73% 0.0038 286.09)")).toBe("#1c1c1e");
    expect(normalizeCssColor("oklch(76.87% 0.0977 157.93 / 0.35)")).toMatch(/^#[\da-f]{6}59$/);
    expect(normalizeCssColor("oklch(0.5 0.1 0.5turn)")).toMatch(/^#[\da-f]{6}$/);

    const degrees = normalizeCssColor("oklch(0.5 0.1 90deg)");
    expect(degrees).toMatch(HEX_COLOR_RE);
    expect(normalizeCssColor("oklch(0.5 0.1 100grad)")).toBe(degrees);
    // At L=0.5 and h=30°, the sRGB boundary is near C=0.2005.
    expect(normalizeCssColor("oklch(0.5 0.4 30 / 50%)")).toBe("#bb0c0080");
    expect(normalizeCssColor("")).toBeNull();
    expect(normalizeCssColor("transparent")).toBeNull();
    expect(normalizeCssColor("oklch(bad)")).toBeNull();
    expect(normalizeCssColor("rgb(1, 2)")).toBeNull();
  });

  it.each([
    "rgb(0x10 0 0)",
    "rgb(0b10% 0 0)",
    "rgb(0 0 0 / 0o1)",
    "rgb(1. 0 0)",
    "oklch(.5 .1 0x10deg)",
  ])("rejects non-CSS numbers in %s", (color) => {
    expect(normalizeCssColor(color)).toBeNull();
  });

  it("accepts signed CSS decimals and exponents", () => {
    expect(normalizeCssColor("rgb(+.5e2 -5 1E+2 / .5)")).toBe("#32006480");
  });
});

describe("applyMonacoTheme with tokens.example.css oklch() values", () => {
  type CapturedTheme = {
    readonly base: string;
    readonly colors: Readonly<Record<string, string>>;
    readonly rules: readonly {
      readonly token: string;
      readonly foreground?: string;
      readonly fontStyle?: string;
    }[];
  };

  const assertPopulatedTheme = (theme: CapturedTheme, expectedBase: string): void => {
    expect(theme.base).toBe(expectedBase);
    const colorValues = Object.values(theme.colors);
    expect(colorValues.length).toBeGreaterThanOrEqual(30);
    expect(theme.rules).toHaveLength(11);
    for (const value of colorValues) {
      expect(value).toMatch(HEX_COLOR_RE);
    }
    for (const rule of theme.rules) {
      expect(rule.foreground).toMatch(TOKEN_FOREGROUND_RE);
    }
  };

  afterEach(() => {
    document.documentElement.removeAttribute("style");
    delete document.documentElement.dataset["theme"];
  });

  it("follows the host theme class/media preference and resolves the source.css mixed border token", () => {
    const fake = createFakeMonaco();
    document.documentElement.classList.add("dark");
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    applyCssVars({
      "--rule": "#000",
      "--muted": "#fff",
      "--rule2": "color-mix(in oklch, var(--rule) 55%, var(--muted))",
    });
    try {
      applyMonacoTheme(fake.api);
      const theme = fake.defineTheme.mock.calls[0]?.[1] as CapturedTheme;
      expect(theme.base).toBe("vs-dark");
      expect(theme.colors["editorWidget.border"]).toBe("#555555");
    } finally {
      document.documentElement.classList.remove("dark");
      vi.unstubAllGlobals();
    }
  });

  it("populates non-empty colors and rules for both light and dark oklch() themes", () => {
    const fake = createFakeMonaco();

    applyCssVars(LIGHT_TOKENS);
    document.documentElement.dataset["theme"] = "light";
    applyMonacoTheme(fake.api);

    const lightTheme = fake.defineTheme.mock.calls[0]?.[1] as CapturedTheme;
    assertPopulatedTheme(lightTheme, "vs");
    expect(lightTheme.colors["editor.background"]).toBe("#ffffff");
    expect(lightTheme.colors["editor.foreground"]).toBe("#1c1c1e");

    applyCssVars(DARK_TOKENS);
    document.documentElement.dataset["theme"] = "dark";
    applyMonacoTheme(fake.api);

    const darkTheme = fake.defineTheme.mock.calls[1]?.[1] as CapturedTheme;
    assertPopulatedTheme(darkTheme, "vs-dark");
    expect(darkTheme.colors["editor.background"]).toBe("#1c1c1e");
    expect(darkTheme.colors["editor.background"]).not.toBe(lightTheme.colors["editor.background"]);
    expect(darkTheme.colors["editor.foreground"]).not.toBe(lightTheme.colors["editor.foreground"]);
  });
});
