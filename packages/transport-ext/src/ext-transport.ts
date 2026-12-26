import {
  type HttpRequest,
  type HttpResponse,
  isProviderError,
  providerError,
  type ProviderError,
  type Transport,
} from "@better-judge/contract";

import type { ExtensionApi } from "./extension-api.ts";

import { createConnectionRules } from "./connection-rule.ts";
import { safeDiagnostic } from "./diagnostic.ts";

const DEFAULT_TIMEOUT_MS = 15_000;

export type ExtTransportOptions = {
  /** `chrome` or `browser`. */
  readonly api: ExtensionApi;
  /** Origin of the extension page that sends the requests: `location.origin`. */
  readonly extensionOrigin: string;
};

type Exchange = {
  readonly request: HttpRequest;
  readonly target: URL;
  /** Fires on the caller's cancellation or on the timeout. */
  readonly signal: AbortSignal;
  /** Records what the exchange is doing, for the diagnostic of an unexpected failure. */
  readonly enter: (stage: string) => void;
};

const parseTarget = (url: string): URL => {
  const target = URL.canParse(url) ? new URL(url) : undefined;
  if (
    target === undefined ||
    !/^https?:$/u.test(target.protocol) ||
    target.username !== "" ||
    target.password !== ""
  ) {
    // The address itself may hold credentials, so the error does not repeat it.
    throw providerError({ kind: "protocol", retryable: false }, "request url", {
      code: "invalid_url",
      reason: "invalid_url",
      uiDiagnostic: "The request needs an absolute HTTP(S) URL without credentials",
    });
  }
  return target;
};

const withoutQuery = (url: URL): string => `${url.origin}${url.pathname}`;

const checkHostPermission = async (
  api: ExtensionApi,
  { request, target }: Exchange,
): Promise<void> => {
  // Firefox rejects match patterns with a port. A pattern without one covers every port.
  const pattern = `${target.protocol}//${target.hostname}/*`;
  let reason = `No host permission for ${pattern}`;
  try {
    if (await api.permissions.contains({ origins: [pattern] })) {
      return;
    }
  } catch (error) {
    reason = `Could not check the host permission for ${pattern}: ${safeDiagnostic(error, request)}`;
  }
  throw providerError({ kind: "forbidden", retryable: false }, "host permission", {
    code: "host_permission",
    reason: "host_permission",
    userMessage: `Разреши расширению доступ к ${target.host} и повтори действие. Запрос не отправлен.`,
    uiDiagnostic: reason,
  });
};

const ruleFailure = (error: unknown, { request, target }: Exchange): ProviderError =>
  providerError({ kind: "protocol", retryable: true }, "connection rule", {
    code: "connection_rule",
    reason: "connection_rule",
    userMessage: `Браузер не дал настроить безопасное соединение с ${target.host}. Запрос не отправлен.`,
    uiDiagnostic: `Could not install the Connection: close rule: ${safeDiagnostic(error, request)}`,
  });

const redirectFailure = ({ target }: Exchange): ProviderError =>
  providerError({ kind: "protocol", retryable: false }, "redirect", {
    code: "redirect",
    reason: "redirect",
    userMessage: `Сервер ${target.host} перенаправил запрос на другой адрес. Проверь адрес сервера.`,
    uiDiagnostic: `Redirect from ${withoutQuery(target)}; the browser hides its status and location`,
  });

const receive = async (exchange: Exchange): Promise<HttpResponse> => {
  const { request, target, signal } = exchange;
  // A caller may have given up while the browser was answering the permission or rule call.
  signal.throwIfAborted();
  exchange.enter("waiting for the response");
  const response = await fetch(target.href, {
    method: request.method,
    ...(request.headers !== undefined && { headers: request.headers }),
    ...(request.body !== undefined && { body: request.body }),
    signal,
    credentials: "omit",
    redirect: "manual",
    referrerPolicy: "no-referrer",
  });
  if (response.type === "opaqueredirect" || response.status === 0) {
    throw redirectFailure(exchange);
  }
  exchange.enter(`reading the HTTP ${response.status} body`);
  // Reading the body here keeps it under the same timeout and signal as the request.
  const body = await response.blob();
  return {
    status: response.status,
    url: withoutQuery(response.url === "" ? target : new URL(response.url)),
    headers: response.headers,
    text: async () => await body.text(),
    bytes: async () => new Uint8Array(await body.arrayBuffer()),
  };
};

/** Browser calls for permissions and rules take no signal, so cancellation has to outrun them. */
const untilAborted = async <T>(work: Promise<T>, signal: AbortSignal): Promise<T> => {
  const aborted = Promise.withResolvers<never>();
  const onAbort = (): void => {
    aborted.reject(signal.reason);
  };
  signal.addEventListener("abort", onAbort, { once: true });
  if (signal.aborted) {
    onAbort();
  }
  try {
    return await Promise.race([aborted.promise, work]);
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
};

const exchangeFailure = (
  error: unknown,
  {
    request,
    stage,
    timeoutMs,
  }: { readonly request: HttpRequest; readonly stage: string; readonly timeoutMs?: number },
): ProviderError => {
  if (isProviderError(error)) {
    return error;
  }
  if (timeoutMs !== undefined) {
    return providerError({ kind: "timeout", retryable: true }, "timeout", {
      timeoutMs,
      uiDiagnostic: `Timeout after ${timeoutMs} ms while ${stage}`,
    });
  }
  // The raw error stays out of `cause`: its text and stack can repeat the request URL.
  const diagnostic = safeDiagnostic(error, request);
  return providerError({ kind: "offline", retryable: true }, diagnostic, {
    uiDiagnostic: `${diagnostic} (while ${stage})`,
  });
};

/**
Sends requests to a judge straight from an extension page. It never repeats a request, and sends
nothing until the host permission is confirmed and the `Connection: close` rule is in place.
*/
export const createExtTransport = ({ api, extensionOrigin }: ExtTransportOptions): Transport => {
  // `host` rather than `origin`: runtimes disagree on the origin of a `moz-extension:` URL.
  const ensureConnectionRule = createConnectionRules(api, new URL(extensionOrigin).host);

  const run = async (exchange: Exchange): Promise<HttpResponse> => {
    await checkHostPermission(api, exchange);
    exchange.enter("installing the connection rule, before sending the request");
    try {
      await ensureConnectionRule(exchange.target.origin);
    } catch (error) {
      throw ruleFailure(error, exchange);
    }
    return await receive(exchange);
  };

  return {
    kind: "ext",
    send: async (request, signal) => {
      const target = parseTarget(request.url);
      const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS;
      const timeout = new AbortController();
      const timer = setTimeout(() => {
        timeout.abort();
      }, timeoutMs);
      const deadline = AbortSignal.any([timeout.signal, ...(signal === undefined ? [] : [signal])]);
      let stage = "checking the host permission, before sending the request";
      const enter = (next: string): void => {
        stage = next;
      };
      try {
        return await untilAborted(run({ request, target, signal: deadline, enter }), deadline);
      } catch (error) {
        throw signal?.aborted === true
          ? new DOMException("Request aborted", "AbortError")
          : exchangeFailure(error, {
              request,
              stage,
              ...(timeout.signal.aborted && { timeoutMs }),
            });
      } finally {
        clearTimeout(timer);
      }
    },
  };
};
