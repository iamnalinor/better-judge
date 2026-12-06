export type HttpRequest = {
  readonly method: "GET" | "POST";
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>>;
  /** Omission also requires manual redirect handling. */
  readonly redirect?: "manual";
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

/** Implementations use manual redirects and apply the request deadline and signal through the last body read. */
export type Transport = {
  readonly kind: "ext" | "fetch" | "wsproxy";
  readonly send: (request: HttpRequest, signal?: AbortSignal) => Promise<HttpResponse>;
};
