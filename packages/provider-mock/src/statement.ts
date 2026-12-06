import { renderToString } from "katex";

import { assumeSanitizedHtml, type SampleTest, type Statement } from "@better-judge/contract";

export type ProblemText = {
  readonly text: string;
  readonly inF: string;
  readonly outF: string;
  readonly samples: readonly SampleTest[];
};

const escape = (text: string): string =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const renderPart = (part: string): string => {
  if (part.startsWith("$")) {
    const delimiter = part.startsWith("$$") ? 2 : 1;
    const tex = part.slice(delimiter, -delimiter);
    const isDisplay = delimiter === 2;
    const html = renderToString(tex, {
      displayMode: isDisplay,
      strict: "ignore",
      throwOnError: false,
    });
    return `<span class="${isDisplay ? "math-display" : "math-inline"}" data-tex="${escape(tex)}">${html}</span>`;
  }
  return part.startsWith("`") ? `<code>${escape(part.slice(1, -1))}</code>` : escape(part);
};

const render = (text: string): string =>
  text
    .split(/(\$\$[\s\S]+?\$\$|\$[^$]+\$|`[^`]+`)/)
    .map((part) => renderPart(part))
    .join("");

export const statementFor = (problem: ProblemText): Statement => ({
  format: "html",
  body: assumeSanitizedHtml(
    `<p>${render(problem.text)}</p><h2>Входные данные</h2><p>${render(problem.inF)}</p><h2>Выходные данные</h2><p>${render(problem.outF)}</p>`,
  ),
  samples: problem.samples,
});
