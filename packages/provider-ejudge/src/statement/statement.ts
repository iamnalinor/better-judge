import { providerError, type SampleTest, type Statement } from "@better-judge/contract";

import { checkLoginPage } from "../client/envelope.ts";
import { domUnavailable, inertHtml } from "../client/inert-html.ts";
import { mediaType, optional } from "../client/validation.ts";
import { sanitizeHtml } from "../sanitize/sanitize-html.ts";

function samples(html: string): SampleTest[] {
  return [...inertHtml(html).querySelectorAll("h4")]
    .filter((h) => /^(?:input|входные данные)$/iu.test(h.textContent.trim()))
    .flatMap((h) => {
      const input = h.nextElementSibling;
      const label = input?.nextElementSibling;
      const output = label?.nextElementSibling;
      return input?.localName === "pre" &&
        output?.localName === "pre" &&
        /^(?:output|выходные данные)$/iu.test(label?.textContent.trim() ?? "")
        ? { input: input.textContent, expected: output.textContent }
        : [];
    });
}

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

export function decodeStatement(text: string, type: string, base: URL): Statement {
  const mime = mediaType(type);
  if (mime.includes("markdown")) {
    return { format: "markdown", body: text };
  }
  if (mime === "text/plain") {
    return { format: "text", body: text };
  }
  if (text.trimStart().startsWith("<")) {
    checkLoginPage(text);
    if (/Statement is not available/iu.test(text) && !text.includes("<h3")) {
      throw providerError({ kind: "notFound", retryable: false }, "statement unavailable");
    }
    const body = sanitizeHtml(text, base);
    const examples = /<(?:problem|examples)\b/u.test(text) ? xmlSamples(text) : samples(body);
    return { format: "html", body, ...(examples.length > 0 && { samples: examples }) };
  }
  return /^#{1,6}\s/mu.test(text)
    ? { format: "markdown", body: text }
    : { format: "text", body: text };
}
