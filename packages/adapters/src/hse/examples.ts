import { assumeSanitizedHtml, type SampleTest, type Statement } from "@better-judge/contract";

const isMatch = (node: Element | null, tag: string, value: string) =>
  node !== null &&
  node.localName === tag &&
  node.childElementCount === 0 &&
  (tag === "pre" ? node.textContent : node.textContent.trim().toLowerCase()) === value;

// Check against provider samples, never infer additional tests from arbitrary preformatted text.
const hasRemovedPair = (heading: Element, sample: SampleTest | undefined): boolean => {
  if (sample?.expected === undefined) {
    return false;
  }
  const nodes: Element[] = [];
  let node = heading.nextElementSibling;
  for (const [tag, value] of [
    ["h4", "input"],
    ["pre", sample.input],
    ["h4", "output"],
    ["pre", sample.expected],
  ] as const) {
    if (node === null || !isMatch(node, tag, value)) {
      return false;
    }
    nodes.push(node);
    node = node.nextElementSibling;
  }
  for (const part of nodes) {
    part.remove();
  }
  return true;
};

export const withoutInlineExamples = (statement: Statement): Statement => {
  const { samples } = statement;
  if (samples === undefined || statement.format !== "html") {
    return statement;
  }
  const template = document.createElement("template");
  template.innerHTML = statement.body;
  let index = 0;
  for (const heading of template.content.querySelectorAll("h3")) {
    if (!isMatch(heading, "h3", "examples")) {
      continue;
    }
    const before = index;
    while (hasRemovedPair(heading, samples[index])) {
      index++;
    }
    if (index > before && heading.nextElementSibling?.localName !== "h4") {
      heading.remove();
    }
  }
  // eslint-disable-next-line unicorn/prefer-dom-node-html-methods -- HTMLTemplateElement.getHTML is absent in jsdom and older browsers.
  return index === 0 ? statement : { ...statement, body: assumeSanitizedHtml(template.innerHTML) };
};
