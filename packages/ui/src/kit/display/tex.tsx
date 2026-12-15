import { Fragment, type JSX, type ReactNode, useEffect } from "react";

import { useKatexRender } from "./katex-loader.ts";

const MAX_CACHE_ENTRIES = 2000;
const renderedCache = new Map<string, string>();

const renderTex = (
  renderToString: NonNullable<ReturnType<typeof useKatexRender>>,
  tex: string,
  isDisplay: boolean,
): string => {
  const key = `${isDisplay ? "D" : "I"}${tex}`;
  const cached = renderedCache.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const html = renderToString(tex, {
    displayMode: isDisplay,
    strict: "ignore",
    throwOnError: false,
  });
  if (renderedCache.size >= MAX_CACHE_ENTRIES) {
    renderedCache.clear();
  }
  renderedCache.set(key, html);
  return html;
};

const BLOCK_GAP = new Set(["P", "H1", "H2", "H3", "H4", "H5", "H6", "PRE", "SECTION", "ARTICLE"]);
const BLOCK_LINE = new Set(["DIV", "LI"]);
const MATH_SELECTOR = ".math-display, .math-inline, .katex-display, .katex";

const findMathRoot = (node: Node): Element | null => {
  const element = node instanceof Element ? node : node.parentElement;
  return (
    element?.closest(".math-display, .katex-display") ?? element?.closest(MATH_SELECTOR) ?? null
  );
};

const texSourceOf = (element: Element): string => {
  const dataTex = element instanceof HTMLElement ? element.dataset["tex"] : undefined;
  const raw = dataTex ?? element.querySelector("annotation")?.textContent ?? "";
  return raw.trim();
};

const wrapTex = (tex: string, delimiter: "$" | "$$"): string =>
  tex.length > 0 ? `${delimiter}${tex}${delimiter}` : "";

const serializeMathElement = (element: Element): null | string => {
  const { classList } = element;
  if (classList.contains("math-display") || classList.contains("katex-display")) {
    return wrapTex(texSourceOf(element), "$$");
  }
  if (classList.contains("math-inline") || classList.contains("katex")) {
    return wrapTex(texSourceOf(element), "$");
  }
  if (classList.contains("katex-mathml")) {
    return wrapTex(element.querySelector("annotation")?.textContent.trim() ?? "", "$");
  }
  return classList.contains("katex-html") ? "" : null;
};

const wrapBlockTag = (tagName: string, inner: string): string => {
  const trimmed = inner.trim();
  if (BLOCK_GAP.has(tagName)) {
    return trimmed.length > 0 ? `\n\n${trimmed}\n\n` : "";
  }
  if (BLOCK_LINE.has(tagName)) {
    return trimmed.length > 0 ? `\n${trimmed}\n` : "";
  }
  return inner;
};

const serializeChildren = (parent: Node): string => {
  let output = "";
  for (const child of parent.childNodes) {
    output += serializeNode(child);
  }
  return output;
};

const serializeNode = (node: Node): string => {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent ?? "";
  }
  if (!(node instanceof Element)) {
    return serializeChildren(node);
  }
  const mathText = serializeMathElement(node);
  if (mathText !== null) {
    return mathText;
  }
  return node.tagName === "BR" ? "\n" : wrapBlockTag(node.tagName, serializeChildren(node));
};

const extractSelectedMathText = (selection: Selection): null | string => {
  const range = selection.getRangeAt(0).cloneRange();
  const startMath = findMathRoot(range.startContainer);
  if (startMath !== null) {
    range.setStartBefore(startMath);
  }
  const endMath = findMathRoot(range.endContainer);
  if (endMath !== null) {
    range.setEndAfter(endMath);
  }
  const fragment = range.cloneContents();
  if (fragment.querySelector(".math-display, .math-inline, .katex, .katex-mathml") === null) {
    return null;
  }
  const text = serializeNode(fragment)
    .replaceAll(/\n{3,}/g, "\n\n")
    .trim();
  return text.length > 0 ? text : null;
};

const handleMathCopy = (event: ClipboardEvent): void => {
  const selection = globalThis.window.getSelection();
  if (
    selection === null ||
    selection.isCollapsed ||
    selection.rangeCount === 0 ||
    event.clipboardData === null
  ) {
    return;
  }
  const text = extractSelectedMathText(selection);
  if (text === null) {
    return;
  }
  event.clipboardData.setData("text/plain", text);
  event.preventDefault();
};

const copyRegistry = { count: 0 };

export const useLatexCopyHandler = (): void => {
  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }
    if (copyRegistry.count === 0) {
      document.addEventListener("copy", handleMathCopy);
    }
    copyRegistry.count += 1;
    return () => {
      copyRegistry.count -= 1;
      if (copyRegistry.count === 0) {
        document.removeEventListener("copy", handleMathCopy);
      }
    };
  }, []);
};

const TOKEN_SPLIT_RE = /(\$\$[\s\S]+?\$\$|\$[^$]+\$|`[^`]+`)/;

const plainText = (text: string): string => text;

export type TexProps = {
  readonly children: string;
  readonly renderText?: ((text: string) => ReactNode) | undefined;
};

const MathToken = ({
  isDisplay,
  katexRender,
  tex,
}: {
  readonly isDisplay: boolean;
  readonly katexRender: ReturnType<typeof useKatexRender>;
  readonly tex: string;
}): JSX.Element => {
  const className = isDisplay ? "math-display" : "math-inline";
  if (katexRender === null) {
    return (
      <span className={className} data-tex={tex}>
        {tex}
      </span>
    );
  }
  return (
    <span
      className={className}
      // eslint-disable-next-line @eslint-react/dom-no-dangerously-set-innerhtml -- KaTeX renderToString output
      dangerouslySetInnerHTML={{ __html: renderTex(katexRender, tex, isDisplay) }}
      data-tex={tex}
    />
  );
};

/** Renders text containing inline `$...$`, display `$$...$$` KaTeX math, and inline `` `code` ``. */
export const Tex = ({ children, renderText = plainText }: TexProps): JSX.Element => {
  useLatexCopyHandler();
  const katexRender = useKatexRender(children.includes("$"));
  const parts = children.split(TOKEN_SPLIT_RE);
  return (
    <>
      {parts.map((part, index) => {
        if (part.startsWith("$$") && part.endsWith("$$") && part.length > 4) {
          return (
            <MathToken
              isDisplay
              katexRender={katexRender}
              // eslint-disable-next-line @eslint-react/no-array-index-key -- fixed tokens split from one string
              key={index}
              tex={part.slice(2, -2)}
            />
          );
        }
        if (part.startsWith("$") && part.endsWith("$") && part.length > 2) {
          return (
            <MathToken
              isDisplay={false}
              katexRender={katexRender}
              // eslint-disable-next-line @eslint-react/no-array-index-key -- fixed tokens split from one string
              key={index}
              tex={part.slice(1, -1)}
            />
          );
        }
        if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
          return (
            <code
              className="rounded-sm bg-wash px-1 py-px font-mono text-[0.86em]"
              // eslint-disable-next-line @eslint-react/no-array-index-key -- fixed tokens split from one string
              key={index}
            >
              {part.slice(1, -1)}
            </code>
          );
        }
        // eslint-disable-next-line @eslint-react/no-array-index-key -- fixed tokens split from one string
        return <Fragment key={index}>{renderText(part)}</Fragment>;
      })}
    </>
  );
};
