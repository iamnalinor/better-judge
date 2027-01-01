import { inertHtml } from "../client/inert-html.ts";

const NON_BREAKING_SPACE = "\u{00A0}";

/** Parses a served page into an inert fragment. Callers remove session tokens beforehand. */
export function pageFragment(markup: string): DocumentFragment {
  return inertHtml(markup);
}

/** Cell contents as plain text: an upstream empty cell is &nbsp;, normalized to "". */
export function cellText(cell: Element | null): string {
  return (cell?.textContent ?? "").replaceAll(NON_BREAKING_SPACE, " ").trim();
}

/** A numeric CGI parameter of a link, validated before any other use. */
export function numericParam(link: Element, base: URL, name: string): string | undefined {
  const value = URL.parse(link.getAttribute("href") ?? "", base)?.searchParams.get(name) ?? "";
  return /^\d+$/u.test(value) ? value : undefined;
}

/** Session tokens must never travel inside parsed markup or extracted model strings. */
export function withoutSecrets(markup: string, secrets: readonly string[]): string {
  let text = markup;
  for (const secret of secrets) {
    if (secret.length > 0) {
      text = text.replaceAll(secret, "");
    }
  }
  return text;
}
