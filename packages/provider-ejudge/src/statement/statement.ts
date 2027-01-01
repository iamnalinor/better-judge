import {
  findInlineSamples,
  providerError,
  type SampleTest,
  type Statement,
} from "@better-judge/contract";

import { checkLoginPage } from "../client/envelope.ts";
import { domUnavailable, inertHtml } from "../client/inert-html.ts";
import { mediaType, optional } from "../client/validation.ts";
import { sanitizeHtml } from "../sanitize/sanitize-html.ts";

function xmlSamples(xml: string): SampleTest[] {
  if (typeof DOMParser === "undefined") {
    throw domUnavailable();
  }
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  return [...doc.querySelectorAll("example")].flatMap((e) => {
    const input = e.querySelector("input");
    return input === null
      ? []
      : {
          input: input.textContent,
          ...optional("expected", e.querySelector("output")?.textContent),
        };
  });
}

function isXmlStatement(text: string): boolean {
  const trimmed = text.trimStart();
  return /^<\?xml\b|^<(?:problem|statement|examples)\b/iu.test(trimmed);
}

function stripDuplicateHeading(
  html: string,
  problem?: { readonly shortName: string; readonly title?: string },
): string {
  if (problem?.title === undefined || problem.title === "") {
    return html;
  }
  const heading = /^(\s*)<h([1-4])\b[^>]*>([^<]*)<\/h\2>/iu.exec(html);
  if (heading === null) {
    return html;
  }
  const text = inertHtml(heading[3] ?? "").textContent;
  const name = /^(?:Problem|Задача) (.+)$/iu.exec(text.trim().replaceAll(/\s+/gu, " "))?.[1];
  const expected = `${problem.shortName}: ${problem.title}`;
  return name === expected.trim().replaceAll(/\s+/gu, " ")
    ? (heading[1] ?? "") + html.slice(heading[0].length)
    : html;
}

const UNAVAILABLE_STATEMENT =
  /Statement is not available|Условие\s+недоступно|Условие\s+задачи\s+недоступно/iu;

type StatementProblem = { readonly shortName: string; readonly title?: string };
type StatementTarget = URL | { readonly base: URL; readonly problem?: StatementProblem };

function decodeMarkupStatement(
  text: string,
  base: URL,
  problem: StatementProblem | undefined,
): Statement {
  checkLoginPage(text);
  if (UNAVAILABLE_STATEMENT.test(text) && !text.includes("<h3")) {
    throw providerError({ kind: "notFound", retryable: false }, "statement unavailable");
  }
  const cleaned = stripDuplicateHeading(text, problem);
  const body = sanitizeHtml(cleaned, base);
  const examples = isXmlStatement(text)
    ? xmlSamples(text)
    : findInlineSamples(inertHtml(body)).map(({ value }) => value);
  return { format: "html", body, ...(examples.length > 0 && { samples: examples }) };
}

export function decodeStatement(text: string, type: string, target: StatementTarget): Statement {
  const mime = mediaType(type);
  if (mime.includes("markdown")) {
    return { format: "markdown", body: text };
  }
  if (mime === "text/plain") {
    return { format: "text", body: text };
  }
  if (text.trimStart().startsWith("<")) {
    const base = target instanceof URL ? target : target.base;
    const problem = target instanceof URL ? undefined : target.problem;
    return decodeMarkupStatement(text, base, problem);
  }
  return /^#{1,6}\s/mu.test(text)
    ? { format: "markdown", body: text }
    : { format: "text", body: text };
}
