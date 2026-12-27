import {
  type HttpRequest,
  type HttpResponse,
  parseRetryAfterMs,
  type ProviderError,
  redactDiagnosticSecrets,
} from "@better-judge/contract";

import { isSubmission } from "./retry-policy.ts";

const BOM = "\u{FEFF}";
const MIN_WHOLE_LEN = 4;
const MIN_LINE_LEN = 8;
const MIN_PREFIX_LEN = 16;
// Only interpret an unqualified code as an authorization code during sign-in.
const AUTH_CODE = /(\bcode["']?[ \t]*[=:][ \t]*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;&"']+)/giu;

function scrubLongPrefix(text: string, needle: string): string {
  if (needle.length < MIN_PREFIX_LEN) {
    return text;
  }
  const head = needle.slice(0, MIN_PREFIX_LEN);
  let out = text;
  let start = out.indexOf(head);
  while (start !== -1) {
    let len = MIN_PREFIX_LEN;
    while (len < needle.length && out[start + len] === needle[len]) {
      len++;
    }
    out = `${out.slice(0, start)}[скрыто]${out.slice(start + len)}`;
    start = out.indexOf(head, start + "[скрыто]".length);
  }
  return out;
}

function normalizedSource(source: string): string {
  return (source.startsWith(BOM) ? source.slice(BOM.length) : source).replaceAll("\r\n", "\n");
}

function sourceVariants(source: string): readonly string[] {
  const withoutBom = source.startsWith(BOM) ? source.slice(BOM.length) : source;
  const lf = normalizedSource(source);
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

function scrubAll(text: string, needles: readonly string[], minLength: number): string {
  let out = text;
  for (const needle of needles) {
    if (needle.length >= minLength) {
      out = out.replaceAll(needle, "[скрыто]");
    }
  }
  return out;
}

/** Removes echoed submission source (whole, line, or long prefix) from a judge rejection message. */
function scrubSubmittedSource(diagnostic: string, source: string): string | undefined {
  const variants = sourceVariants(source);
  if (variants.length === 0) {
    return diagnostic;
  }
  if (variants.includes(diagnostic.trim())) {
    return undefined;
  }
  const lf = normalizedSource(source);
  const lines = lf.split("\n").map((line) => line.trim());
  const withoutWhole = scrubAll(diagnostic, variants, MIN_WHOLE_LEN);
  const text = scrubAll(scrubLongPrefix(withoutWhole, lf.trim()), lines, MIN_LINE_LEN);
  return ["", "[скрыто]"].includes(text.trim()) ? undefined : text;
}

function diagnosticWithoutCredentials(
  diagnostic: string,
  requestBody: HttpRequest["body"],
  sessionSecrets: readonly string[],
): string {
  let text = diagnostic;
  for (const secret of [requestBody?.get("password"), ...sessionSecrets]) {
    if (typeof secret === "string" && secret !== "") {
      text = text.replaceAll(secret, "[скрыто]");
    }
  }
  return redactDiagnosticSecrets(text);
}

function retryDetails(
  error: ProviderError,
  response: HttpResponse | undefined,
): { readonly retryAfterMs?: number; readonly retryAt?: number } {
  const retryHeader =
    response?.status === 429 || response?.status === 503
      ? parseRetryAfterMs(response.headers.get("retry-after"))
      : undefined;
  const delay = error.retryAfterMs ?? retryHeader;
  const retryAt = error.retryAt ?? (delay === undefined ? undefined : Date.now() + delay);
  return {
    ...(delay !== undefined && { retryAfterMs: delay }),
    ...(retryAt !== undefined && { retryAt }),
  };
}

function redactedUiDiagnostic(
  diagnostic: string | undefined,
  {
    action,
    req,
    sessionSecrets,
    submittedSource,
  }: {
    readonly action: string;
    readonly req: HttpRequest;
    readonly sessionSecrets: readonly string[];
    readonly submittedSource: string | undefined;
  },
): string | undefined {
  if (diagnostic === undefined) {
    return undefined;
  }
  const withoutSource =
    submittedSource === undefined ? diagnostic : scrubSubmittedSource(diagnostic, submittedSource);
  if (withoutSource === undefined) {
    return undefined;
  }
  const masked =
    action === "login-json" || action === "enter-contest-json"
      ? withoutSource.replaceAll(AUTH_CODE, "$1[скрыто]")
      : withoutSource;
  const cleaned = diagnosticWithoutCredentials(masked, req.body, sessionSecrets);
  return cleaned.trim() === "" || cleaned.trim() === "[скрыто]" ? undefined : cleaned;
}

async function submittedFileText(action: string, req: HttpRequest): Promise<string | undefined> {
  if (!isSubmission(action) || !(req.body instanceof FormData)) {
    return undefined;
  }
  const file = req.body.get("file");
  return file instanceof Blob ? await file.text() : undefined;
}

export async function requestFailure(
  error: ProviderError,
  {
    action,
    req,
    sessionSecrets,
    url,
    response,
  }: {
    readonly action: string;
    readonly req: HttpRequest;
    /** Values of the session that must never reach a diagnostic. */
    readonly sessionSecrets: readonly string[];
    readonly url: URL;
    readonly response: HttpResponse | undefined;
  },
): Promise<ProviderError> {
  const status = response?.status;
  const submittedSource =
    error.uiDiagnostic === undefined ? undefined : await submittedFileText(action, req);
  const uiDiagnostic = redactedUiDiagnostic(error.uiDiagnostic, {
    action,
    req,
    sessionSecrets,
    submittedSource,
  });
  Object.assign(error, {
    ...retryDetails(error, response),
    requestDiagnostic: {
      operation: action,
      resource: `${url.origin}${url.pathname}`,
      ...(status !== undefined && status > 0 && { status }),
    },
  });
  if (uiDiagnostic === undefined) {
    Reflect.deleteProperty(error, "uiDiagnostic");
  } else {
    Object.assign(error, { uiDiagnostic });
  }
  return error;
}
