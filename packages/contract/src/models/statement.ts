declare const htmlBrand: unique symbol;
export type SanitizedHtml = string & { readonly [htmlBrand]: true };

export const assumeSanitizedHtml = (value: string): SanitizedHtml => value as SanitizedHtml;

/** An absent expected value is ungraded. The empty string is a valid expected output. */
export type SampleTest = { readonly input: string; readonly expected?: string };

/**
Markdown and text bodies are raw strings that can contain HTML. Render Markdown
with raw HTML disabled and insert plain text as text to keep markup inert.
*/
export type Statement = (
  | { readonly format: "html"; readonly body: SanitizedHtml }
  | { readonly format: "markdown"; readonly body: string }
  | { readonly format: "text"; readonly body: string }
) & { readonly samples?: readonly SampleTest[] };

const hasLabel = (label: Element, pattern: RegExp): boolean =>
  pattern.test(label.textContent.trim().replaceAll(/\s+/gu, " "));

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
    !hasLabel(outputLabel, /^(?:output|выходные данные|результат работы)$/iu)
  ) {
    return;
  }
  return {
    label,
    blocks: [input, outputLabel, output],
    value: { input: input.textContent, expected: output.textContent },
  };
};

/** eJudge generates these headings in the session language, independently of the UI. */
export const findInlineSamples = (
  content: DocumentFragment,
): readonly {
  readonly label: HTMLHeadingElement;
  readonly blocks: readonly Element[];
  readonly value: SampleTest;
}[] =>
  [...content.querySelectorAll("h4")]
    .map((label) => readInlineSample(label))
    .filter((sample) => sample !== undefined);
