export type HttpRequest = {
  /**
  A safe read: it may share a pooled connection and run concurrently with other reads.
  The transport may replay it only when no response was received. Unmarked POSTs
  require a fresh connection.
  */
  readonly isReadOnly?: boolean;
  readonly method: "GET" | "POST";
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: FormData | URLSearchParams;
  readonly timeoutMs?: number;
};

export type HttpResponse = {
  readonly status: number;
  /** Transports strip the query and fragment before exposing this URL. */
  readonly url: string;
  readonly headers: Pick<Headers, "entries" | "get" | "has">;
  readonly text: () => Promise<string>;
  readonly bytes: () => Promise<Uint8Array>;
};

/**
Transports handle redirects manually so callers can inspect each response. The
request deadline and signal apply through the last body read. Signal cancellation
rejects with the standard fetch AbortError so connectivity monitors can distinguish
a caller's cancellation from a ProviderError indicating a lost connection.
*/
export type Transport = {
  readonly kind: "ext" | "fetch" | (string & {});
  readonly send: (request: HttpRequest, signal?: AbortSignal) => Promise<HttpResponse>;
};
