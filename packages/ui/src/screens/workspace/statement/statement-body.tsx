import { renderToString } from "katex";
import { type JSX, useLayoutEffect, useMemo, useRef } from "react";

import type { SampleTest, SanitizedHtml, Statement } from "@better-judge/contract";

import { useLatexCopyHandler } from "../../../kit/display/tex.tsx";
import { CopyIcon } from "../../parts/copy-icon.tsx";
import { MarkdownStatementBody } from "./markdown-view.tsx";
import { type AttachmentLoader, bindHtmlContainerAttachments } from "./statement-attachments.ts";

export type HtmlStatementViewProps = {
  readonly html: SanitizedHtml;
  readonly loadAttachment?: AttachmentLoader;
};

const SKIP_MATH_TAGS = new Set(["CODE", "PRE", "SCRIPT", "STYLE", "TEXTAREA"]);
const MATH_TOKEN_RE = /(\$\$[\s\S]+?\$\$|\$[^$]+\$)/;

const shouldSkipTextNode = (node: Text): boolean => {
  let parent = node.parentElement;
  while (parent !== null) {
    if (SKIP_MATH_TAGS.has(parent.tagName) || parent.classList.contains("katex")) {
      return true;
    }
    parent = parent.parentElement;
  }
  return false;
};

const buildMathNode = (part: string): Node => {
  const isDisplay = part.startsWith("$$") && part.endsWith("$$") && part.length > 4;
  const isInline = !isDisplay && part.startsWith("$") && part.endsWith("$") && part.length > 2;
  if (!isDisplay && !isInline) {
    return document.createTextNode(part);
  }
  const tex = isDisplay ? part.slice(2, -2) : part.slice(1, -1);
  const span = document.createElement("span");
  span.className = isDisplay ? "math-display" : "math-inline";
  span.dataset["tex"] = tex;
  span.innerHTML = renderToString(tex, {
    displayMode: isDisplay,
    strict: "ignore",
    throwOnError: false,
  });
  return span;
};

const collectMathTextNodes = (container: HTMLElement): readonly Text[] => {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let current = walker.nextNode();
  while (current !== null) {
    if (current instanceof Text && current.data.includes("$") && !shouldSkipTextNode(current)) {
      nodes.push(current);
    }
    current = walker.nextNode();
  }
  return nodes;
};

const renderMathInHtmlContainer = (container: HTMLElement): void => {
  for (const node of collectMathTextNodes(container)) {
    const parts = node.data.split(MATH_TOKEN_RE).filter((part) => part.length > 0);
    if (parts.length <= 1) {
      continue;
    }
    const fragment = document.createDocumentFragment();
    for (const part of parts) {
      fragment.append(buildMathNode(part));
    }
    node.replaceWith(fragment);
  }
};

/** Strictly requires the SanitizedHtml brand from the contract; never accepts raw strings. */
export const HtmlStatementView = ({
  html,
  loadAttachment,
}: HtmlStatementViewProps): JSX.Element => {
  const containerRef = useRef<HTMLDivElement>(null);
  useLatexCopyHandler();

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (container === null) {
      return;
    }
    const template = document.createElement("template");
    template.innerHTML = html;
    const cleanup = bindHtmlContainerAttachments(template.content, loadAttachment);
    container.replaceChildren(template.content);
    renderMathInHtmlContainer(container);
    return () => {
      cleanup();
      container.replaceChildren();
    };
  }, [html, loadAttachment]);

  return (
    <div
      className="flex flex-col gap-3 leading-[1.6] text-ink [&_code]:rounded-sm [&_code]:bg-wash [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.86em] [&_h2]:text-subhead [&_h2]:font-bold [&_h3]:text-subhead [&_h3]:font-bold [&_h4]:text-footnote [&_h4]:font-semibold [&_img]:my-2 [&_img]:max-w-full [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-wash2 [&_pre]:p-3 [&_pre]:font-mono [&_pre]:text-footnote"
      ref={containerRef}
    />
  );
};

const SampleBox = ({
  label,
  value,
}: {
  readonly label: string;
  readonly value: string;
}): JSX.Element => (
  <div className="min-w-0 rounded-md bg-wash2 px-3 py-2.5">
    <div className="mb-1 flex items-center justify-between gap-2">
      <span className="text-caption text-faint">{label}</span>
      <CopyIcon compact text={value} title={`Скопировать ${label.toLowerCase()}`} />
    </div>
    <code className="block overflow-x-auto font-mono text-footnote whitespace-pre text-ink">
      {value}
    </code>
  </div>
);

const SamplesList = ({
  samples,
}: {
  readonly samples: readonly SampleTest[];
}): JSX.Element | null => {
  if (samples.length === 0) {
    return null;
  }
  return (
    <div className="mt-2 flex flex-col gap-3.5">
      {samples.map((sample, idx) => (
        // eslint-disable-next-line @eslint-react/no-array-index-key -- positional problem samples
        <div className="flex flex-col gap-2" key={idx}>
          <h2 className="m-0 text-subhead font-semibold text-ink">{`Пример ${idx + 1}`}</h2>
          <div className="grid gap-2">
            <SampleBox label="Ввод" value={sample.input} />
            {sample.expected !== undefined && <SampleBox label="Вывод" value={sample.expected} />}
          </div>
        </div>
      ))}
    </div>
  );
};

const StatementFormatBody = ({
  loadAttachment,
  statement,
}: {
  readonly statement: Statement;
  readonly loadAttachment?: AttachmentLoader;
}): JSX.Element => {
  if (statement.format === "html") {
    return (
      <HtmlStatementView
        html={statement.body}
        {...(loadAttachment !== undefined && { loadAttachment })}
      />
    );
  }
  if (statement.format === "markdown") {
    return (
      <MarkdownStatementBody
        body={statement.body}
        {...(loadAttachment !== undefined && { loadAttachment })}
      />
    );
  }
  return (
    <pre className="m-0 overflow-x-auto font-mono text-footnote/relaxed whitespace-pre-wrap text-ink">
      {statement.body}
    </pre>
  );
};

const hasLabel = (label: Element | null | undefined, pattern: RegExp): boolean =>
  pattern.test(label?.textContent.trim() ?? "");

const readInlineSample = (label: Element): SampleTest | undefined => {
  const input = label.nextElementSibling;
  const outputLabel = input?.nextElementSibling;
  const output = outputLabel?.nextElementSibling;
  return input?.localName === "pre" &&
    output?.localName === "pre" &&
    hasLabel(label, /^(?:input|входные данные)$/iu) &&
    hasLabel(outputLabel, /^(?:output|выходные данные)$/iu)
    ? { input: input.textContent, expected: output.textContent }
    : undefined;
};

const findSeparateSamples = (
  html: SanitizedHtml,
  samples: readonly SampleTest[],
): readonly SampleTest[] => {
  if (typeof document === "undefined" || samples.length === 0) {
    return samples;
  }
  const template = document.createElement("template");
  template.innerHTML = html;
  const inlineSamples = [...template.content.querySelectorAll("h4")]
    .map((label) => readInlineSample(label))
    .filter((inline) => inline !== undefined);
  return samples.filter((sample) =>
    inlineSamples.every(
      (inline) => inline.input !== sample.input || inline.expected !== sample.expected,
    ),
  );
};

export type StatementBodyProps = {
  readonly statement: Statement;
  readonly fallbackSamples?: readonly SampleTest[];
  readonly loadAttachment?: AttachmentLoader;
};

/** Renders problem statements in html (SanitizedHtml), markdown (no raw HTML), or plain text formats. */
export const StatementBody = ({
  fallbackSamples,
  loadAttachment,
  statement,
}: StatementBodyProps): JSX.Element => {
  const samples = useMemo(() => {
    const resolved = statement.samples ?? fallbackSamples ?? [];
    return statement.format === "html" ? findSeparateSamples(statement.body, resolved) : resolved;
  }, [statement, fallbackSamples]);

  return (
    <div className="flex flex-col gap-3.5">
      <StatementFormatBody
        statement={statement}
        {...(loadAttachment !== undefined && { loadAttachment })}
      />
      <SamplesList samples={samples} />
    </div>
  );
};
