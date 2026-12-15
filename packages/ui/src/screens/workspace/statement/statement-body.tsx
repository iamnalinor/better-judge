import { type JSX, useLayoutEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";

import type { SampleTest, SanitizedHtml, Statement } from "@better-judge/contract";

import { getKatexRender, useKatexRender } from "../../../kit/display/katex-loader.ts";
import { useLatexCopyHandler } from "../../../kit/display/tex.tsx";
import { CopyIcon } from "../../parts/copy-icon.tsx";
import { MarkdownStatementBody } from "./markdown-view.tsx";
import { type AttachmentOptions, bindHtmlContainerAttachments } from "./statement-attachments.ts";
import { renderHtmlEmphasis } from "./statement-emphasis.tsx";

export type HtmlStatementViewProps = AttachmentOptions & {
  readonly html: SanitizedHtml;
};

const SKIP_MATH_TAGS = new Set(["CODE", "PRE", "SCRIPT", "STYLE", "TEXTAREA"]);
const MATH_TOKEN_RE = /(\$\$[\s\S]+?\$\$|\$(?!\s)(?:[^$\n]|\\\$)+(?<!\s)\$)/;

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

const buildMathNode = (
  part: string,
  renderToString: NonNullable<ReturnType<typeof getKatexRender>>,
): Node => {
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

export const renderMathInHtmlContainer = (
  container: HTMLElement,
  renderToString: ReturnType<typeof getKatexRender> = getKatexRender(),
): void => {
  if (renderToString === null) {
    return;
  }
  for (const node of collectMathTextNodes(container)) {
    const parts = node.data.split(MATH_TOKEN_RE);
    if (parts.length <= 1) {
      continue;
    }
    const fragment = document.createDocumentFragment();
    for (const part of parts) {
      if (part.length > 0) {
        fragment.append(buildMathNode(part, renderToString));
      }
    }
    node.replaceWith(fragment);
  }
};

const statementTemplate = (html: SanitizedHtml): HTMLTemplateElement => {
  const template = document.createElement("template");
  template.innerHTML = html;
  return template;
};

const hasLabel = (label: Element, pattern: RegExp): boolean =>
  pattern.test(label.textContent.trim());

const readInlineSample = (label: HTMLHeadingElement) => {
  const input = label.nextElementSibling;
  if (input?.localName !== "pre" || !hasLabel(label, /^(?:input|входные данные)$/iu)) {
    return;
  }
  const outputLabel = input.nextElementSibling;
  const output = outputLabel?.nextElementSibling;
  if (
    outputLabel === null ||
    output?.localName !== "pre" ||
    !hasLabel(outputLabel, /^(?:output|выходные данные)$/iu)
  ) {
    return;
  }
  return {
    label,
    blocks: [input, outputLabel, output],
    value: { input: input.textContent, expected: output.textContent },
  };
};

const findInlineSamples = (content: DocumentFragment) =>
  [...content.querySelectorAll("h4")]
    .map((label) => readInlineSample(label))
    .filter((sample) => sample !== undefined);

const mountInlineSamples = (
  content: DocumentFragment,
  inlineSamples: readonly { readonly mount: HTMLDivElement }[],
): void => {
  for (const [index, { label, blocks }] of findInlineSamples(content).entries()) {
    const entry = inlineSamples[index];
    if (entry === undefined) {
      continue;
    }
    label.replaceWith(entry.mount);
    for (const block of blocks) {
      block.remove();
    }
  }
};

/** Strictly requires the SanitizedHtml brand from the contract; never accepts raw strings. */
export const HtmlStatementView = ({
  html,
  instance,
  loadAttachment,
}: HtmlStatementViewProps): JSX.Element => {
  const containerRef = useRef<HTMLDivElement>(null);
  useLatexCopyHandler();
  const katexRender = useKatexRender(html.includes("$"));
  const inlineSamples = useMemo(
    () =>
      typeof document === "undefined"
        ? []
        : findInlineSamples(statementTemplate(html).content).map(({ value }, index) => ({
            mount: document.createElement("div"),
            key: String(index),
            value,
          })),
    [html],
  );

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (container === null) {
      return;
    }
    const template = statementTemplate(html);
    mountInlineSamples(template.content, inlineSamples);
    const cleanup = bindHtmlContainerAttachments(template.content, loadAttachment, instance);
    container.replaceChildren(template.content);
    renderMathInHtmlContainer(container, getKatexRender());
    renderHtmlEmphasis(container);
    return () => {
      cleanup();
      container.replaceChildren();
    };
  }, [html, inlineSamples, instance, loadAttachment]);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (container === null || katexRender === null) {
      return;
    }
    renderMathInHtmlContainer(container, katexRender);
  }, [html, inlineSamples, instance, katexRender, loadAttachment]);

  return (
    <>
      <div
        className="flex flex-col gap-3 leading-[1.6] text-ink [&_code:not([data-bj-sample-code])]:rounded-sm [&_code:not([data-bj-sample-code])]:bg-wash [&_code:not([data-bj-sample-code])]:px-1 [&_code:not([data-bj-sample-code])]:font-mono [&_code:not([data-bj-sample-code])]:text-[0.86em] [&_h2]:text-subhead [&_h2]:font-bold [&_h3]:text-subhead [&_h3]:font-bold [&_h4]:text-footnote [&_h4]:font-semibold [&_img]:my-2 [&_img]:max-w-full [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-wash2 [&_pre]:p-3 [&_pre]:font-mono [&_pre]:text-footnote"
        data-bj-statement=""
        ref={containerRef}
      />
      {inlineSamples.map(({ mount, value, key }) =>
        createPortal(<SampleFields sample={value} />, mount, key),
      )}
    </>
  );
};

const SampleBox = ({
  label,
  value,
}: {
  readonly label: string;
  readonly value: string;
}): JSX.Element => {
  const sampleRef = useRef<HTMLElement>(null);
  return (
    <div className="bj-statement-sample min-w-0 rounded-md px-3 py-2.5">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-caption text-faint">{label}</span>
        <CopyIcon
          compact
          copySource={sampleRef}
          text={value}
          title={`Скопировать ${label.toLowerCase()}`}
        />
      </div>
      <code
        className="block overflow-x-auto font-mono text-footnote whitespace-pre"
        data-bj-sample-code=""
        ref={sampleRef}
      >
        {value}
      </code>
    </div>
  );
};

const SampleFields = ({ sample }: { readonly sample: SampleTest }): JSX.Element => (
  <div className="grid grid-cols-1 gap-2">
    <SampleBox label="Ввод" value={sample.input} />
    {sample.expected !== undefined && <SampleBox label="Вывод" value={sample.expected} />}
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
    <div className="flex flex-col gap-3.5">
      {samples.map((sample, idx) => (
        // eslint-disable-next-line @eslint-react/no-array-index-key -- positional problem samples
        <div className="flex flex-col gap-2" key={idx}>
          <h2 className="m-0 mt-1 text-subhead font-semibold">{`Пример ${idx + 1}`}</h2>
          <SampleFields sample={sample} />
        </div>
      ))}
    </div>
  );
};

const StatementFormatBody = ({
  statement,
  ...attachments
}: AttachmentOptions & { readonly statement: Statement }): JSX.Element => {
  if (statement.format === "html") {
    return <HtmlStatementView html={statement.body} {...attachments} />;
  }
  if (statement.format === "markdown") {
    return <MarkdownStatementBody body={statement.body} {...attachments} />;
  }
  return (
    <pre className="m-0 overflow-x-auto font-mono text-footnote/relaxed whitespace-pre-wrap text-ink">
      {statement.body}
    </pre>
  );
};

const findSeparateSamples = (
  html: SanitizedHtml,
  samples: readonly SampleTest[],
): readonly SampleTest[] => {
  if (typeof document === "undefined" || samples.length === 0) {
    return samples;
  }
  const inlineSamples = findInlineSamples(statementTemplate(html).content);
  return samples.filter((sample) =>
    inlineSamples.every(
      ({ value }) => value.input !== sample.input || value.expected !== sample.expected,
    ),
  );
};

export type StatementBodyProps = AttachmentOptions & {
  readonly statement: Statement;
  readonly fallbackSamples?: readonly SampleTest[];
};

/** Renders problem statements in html (SanitizedHtml), markdown (no raw HTML), or plain text formats. */
export const StatementBody = ({
  fallbackSamples,
  statement,
  ...attachments
}: StatementBodyProps): JSX.Element => {
  const samples = useMemo(() => {
    const resolved = statement.samples ?? fallbackSamples ?? [];
    return statement.format === "html" ? findSeparateSamples(statement.body, resolved) : resolved;
  }, [statement, fallbackSamples]);

  return (
    <div className="flex flex-col gap-3.5">
      <StatementFormatBody statement={statement} {...attachments} />
      <SamplesList samples={samples} />
    </div>
  );
};
