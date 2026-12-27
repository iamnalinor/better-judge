const BOM = "\u{FEFF}";
const MIN_WHOLE_LEN = 4;
const MIN_LINE_LEN = 8;
const MIN_PREFIX_LEN = 16;

function scrubLongPrefix(text: string, needle: string): string {
  if (needle.length < MIN_PREFIX_LEN) {
    return text;
  }
  const head = needle.slice(0, MIN_PREFIX_LEN);
  let out = text;
  let from = 0;
  for (;;) {
    const start = out.indexOf(head, from);
    if (start === -1) {
      return out;
    }
    let len = MIN_PREFIX_LEN;
    while (len < needle.length && out[start + len] === needle[len]) {
      len++;
    }
    out = `${out.slice(0, start)}[скрыто]${out.slice(start + len)}`;
    from = start + "[скрыто]".length;
  }
}

function sourceVariants(source: string): readonly string[] {
  const withoutBom = source.startsWith(BOM) ? source.slice(BOM.length) : source;
  const lf = withoutBom.replaceAll("\r\n", "\n");
  const crlf = lf.replaceAll("\n", "\r\n");
  return [
    ...new Set([
      source,
      withoutBom,
      source.trim(),
      withoutBom.trim(),
      lf,
      lf.trim(),
      crlf,
      crlf.trim(),
    ]),
  ]
    .filter((variant) => variant !== "")
    .toSorted((a, b) => b.length - a.length);
}

/** Removes echoed submission source (whole, line, or long prefix) from a judge rejection message. */
export function scrubSubmittedSource(diagnostic: string, source: string): string | undefined {
  const variants = sourceVariants(source);
  if (variants.length === 0) {
    return diagnostic;
  }
  if (variants.some((variant) => diagnostic.trim() === variant)) {
    return undefined;
  }
  let text = diagnostic;
  for (const variant of variants) {
    if (variant.length >= MIN_WHOLE_LEN) {
      text = text.replaceAll(variant, "[скрыто]");
    }
  }
  const lf = (source.startsWith(BOM) ? source.slice(BOM.length) : source).replaceAll("\r\n", "\n");
  text = scrubLongPrefix(text, lf.trim());
  for (const line of lf.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length >= MIN_LINE_LEN) {
      text = text.replaceAll(trimmed, "[скрыто]");
    }
  }
  return text.trim() === "[скрыто]" || text.trim() === "" ? undefined : text;
}
