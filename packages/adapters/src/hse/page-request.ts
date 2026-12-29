import {
  type CatalogContext,
  type HttpResponse,
  isProviderError,
  parseRetryAfterMs,
  type ProviderError,
  providerError,
  type ProviderErrorKind,
} from "@better-judge/contract";

import {
  type DescribeError,
  hseTransportError,
  type PageFailure,
  type PageRequest,
} from "./page-diagnostic.ts";

const retryAfterAt = (response: HttpResponse, now = Date.now()): number | undefined => {
  if (response.status !== 429 && response.status !== 503) {
    return undefined;
  }
  const ms = parseRetryAfterMs(response.headers.get("Retry-After"), now);
  return ms === undefined || ms <= 0 ? undefined : now + Math.ceil(ms / 1000) * 1000;
};

export const PAGE_TIMEOUT_MS = 8000;

export type Page = { readonly document: Document; readonly url: URL };

export class HsePageHttpError extends Error {
  readonly status: number;
  readonly url: string;
  readonly retryAt: number | undefined;

  constructor(status: number, url: string, retryAt?: number) {
    super(`HSE page request failed with HTTP ${status}.`);
    this.status = status;
    this.url = url;
    this.retryAt = retryAt;
  }
}

/** Reading a page submits nothing, so an unknown submission outcome cannot describe its failure. */
type PageErrorKind = Exclude<ProviderErrorKind, "submitOutcomeUnknown">;

// The judge provider maps and retries the same statuses, so one screen names both failures alike.
const STATUS_KINDS: ReadonlyMap<number, PageErrorKind> = new Map([
  [403, "forbidden"],
  [404, "notFound"],
  [408, "timeout"],
  [429, "rateLimited"],
]);
const RETRYABLE_STATUSES: ReadonlySet<number> = new Set([408, 429, 500, 502, 503, 504]);

export const hsePageErrorKind = (error: unknown): PageErrorKind => {
  if (error instanceof DOMException && error.name === "TimeoutError") {
    return "timeout";
  }
  if (error instanceof HsePageHttpError) {
    return STATUS_KINDS.get(error.status) ?? "protocol";
  }
  return isProviderError(error) && error.kind !== "submitOutcomeUnknown" ? error.kind : "protocol";
};

export const isRetryablePageError = (error: unknown): boolean =>
  error instanceof HsePageHttpError
    ? RETRYABLE_STATUSES.has(error.status)
    : isProviderError(error) && error.retryable;

export async function readPage(
  { instance, transport }: CatalogContext,
  path: string,
  signal?: AbortSignal,
): Promise<Page> {
  signal?.throwIfAborted();
  const url = new URL(path, instance.origin);
  const response = await transport.send(
    { method: "GET", url: url.href, timeoutMs: PAGE_TIMEOUT_MS, isReadOnly: true },
    signal,
  );
  signal?.throwIfAborted();
  if (response.status < 200 || response.status >= 300) {
    throw new HsePageHttpError(response.status, url.href, retryAfterAt(response));
  }
  const html = await response.text();
  signal?.throwIfAborted();
  return { document: new DOMParser().parseFromString(html, "text/html"), url };
}

export const hsePageFailure = (
  failure: PageFailure,
  meta: PageRequest,
  source: { readonly describeError: DescribeError; readonly error: unknown },
): ProviderError => {
  const { error } = source;
  if (!(error instanceof HsePageHttpError)) {
    return hseTransportError(failure, meta, source);
  }
  return providerError(failure, meta.cause, {
    httpStatus: error.status,
    ...(error.retryAt !== undefined && { retryAt: error.retryAt }),
    requestDiagnostic: {
      source: "publication",
      resource: error.url,
      operation: meta.operation,
      status: error.status,
    },
  });
};

/** The server answered, but not with the page this adapter knows how to read. */
export const unrecognizedPage = ({ cause, operation, url }: PageRequest): ProviderError =>
  providerError({ kind: "protocol", retryable: true }, cause, {
    code: "unrecognized_page",
    reason: `unrecognized_page on ${url} by ${operation}`,
    uiDiagnostic: `Unrecognized page structure on ${url} by ${operation}`,
    requestDiagnostic: { source: "publication", resource: url, operation },
  });
