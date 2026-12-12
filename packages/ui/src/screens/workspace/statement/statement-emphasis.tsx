import { Fragment, type JSX } from "react";

// Keep breakable spaces in the inline flow so emphasis can wrap between words.
const SPACES = /([ \t\n\r\f]+)/u;
const ITALICS = "i, em, var";
const EXCLUDED =
  "code, pre, textarea, script, style, math, svg, .katex, .math-inline, .math-display";
const WORD_CLASS = "bj-statement-italic-word";

const emphasisParts = (text: string) => text.split(SPACES);
const isWord = (part: string, index: number) => part !== "" && index % 2 === 0;

export const renderEmphasizedText = (text: string): JSX.Element => (
  <>
    {emphasisParts(text).map((part, index) =>
      isWord(part, index) ? (
        // eslint-disable-next-line @eslint-react/no-array-index-key -- parts of one text token
        <span className={WORD_CLASS} key={index}>
          {part}
        </span>
      ) : (
        // eslint-disable-next-line @eslint-react/no-array-index-key -- parts of one text token
        <Fragment key={index}>{part}</Fragment>
      ),
    )}
  </>
);

const isEmphasized = (node: Node): node is Text => {
  const parent = node.parentElement;
  return (
    node instanceof Text &&
    parent !== null &&
    parent.closest(ITALICS) !== null &&
    parent.closest(EXCLUDED) === null
  );
};

const replaceEmphasizedText = (node: Text): void => {
  const { ownerDocument } = node;
  const fragment = ownerDocument.createDocumentFragment();
  for (const [index, part] of emphasisParts(node.data).entries()) {
    if (isWord(part, index)) {
      const word = ownerDocument.createElement("span");
      word.className = WORD_CLASS;
      word.textContent = part;
      fragment.append(word);
    } else {
      fragment.append(part);
    }
  }
  node.replaceWith(fragment);
};

export const renderHtmlEmphasis = (container: HTMLElement): void => {
  const walker = container.ownerDocument.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (isEmphasized(node)) {
      textNodes.push(node);
    }
  }
  for (const node of textNodes) {
    replaceEmphasizedText(node);
  }
};
