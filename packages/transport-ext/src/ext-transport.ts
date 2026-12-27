import {
  type FailureDetail,
  type HttpRequest,
  type HttpResponse,
  isProviderError,
  providerError,
  type ProviderError,
  type ProviderErrorKind,
  type Transport,
} from "@better-judge/contract";

import type { TransportApi } from "./extension-api.ts";

import { createConnectionRules } from "./connection-rule.ts";
import { safeDiagnostic } from "./diagnostic.ts";
import { untilAborted } from "./until-aborted.ts";

const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_TIMEOUT_MS = 2_147_483_647;
export const LOOPBACK_HOSTS: readonly string[] = ["localhost", "127.0.0.1", "[::1]"];

export const isInsecureUrl = (target: URL): boolean =>
  target.protocol === "http:" && !LOOPBACK_HOSTS.includes(target.hostname);

export type ExtTransportOptions = {
  /** `chrome` or `browser`. */
  readonly api: TransportApi;
  /** Origin of the extension page that sends the requests: `location.origin`. */
  readonly extensionOrigin: string;
};

type RefusalKind = Exclude<ProviderErrorKind, "submitOutcomeUnknown">;

type Stage =
  | { readonly kind: "checking_permission" }
  | { readonly kind: "installing_rule" }
  | { readonly kind: "reading_body"; readonly status: number }
  | { readonly kind: "waiting_response" };

type Exchange = {
  readonly request: HttpRequest;
  readonly target: URL;
  /** Fires on the caller's cancellation or on the timeout. */
  readonly signal: AbortSignal;
  /** Records what the exchange is doing, for the diagnostic of an unexpected failure. */
  readonly enter: (stage: Stage) => void;
};

const refusal = (
  {
    kind,
    retryable,
    code,
  }: { readonly kind: RefusalKind; readonly retryable: boolean; readonly code: string },
  cause: string,
  detail: Omit<FailureDetail, "code" | "reason">,
): ProviderError => providerError({ kind, retryable }, cause, { code, reason: code, ...detail });

const isBeforeSend = (stage: Stage): boolean =>
  stage.kind === "checking_permission" || stage.kind === "installing_rule";

const describeStage = (stage: Stage): string => {
  switch (stage.kind) {
    case "checking_permission": {
      return "checking the host permission, before sending the request";
    }
    case "installing_rule": {
      return "installing the connection rule, before sending the request";
    }
    case "waiting_response": {
      return "waiting for the response";
    }
    case "reading_body": {
      return `reading the HTTP ${stage.status} body`;
    }
  }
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
    throw refusal({ kind: "protocol", retryable: false, code: "invalid_url" }, "request url", {
      uiDiagnostic: "The request needs an absolute HTTP(S) URL without credentials",
    });
  }
  if (isInsecureUrl(target)) {
    throw refusal({ kind: "protocol", retryable: false, code: "insecure_url" }, "request url", {
      uiDiagnostic:
        "HTTPS is required; plain HTTP is allowed only for localhost, 127.0.0.1 and [::1]",
    });
  }
  return target;
};

const resolveTimeoutMs = (timeoutMs: number | undefined): number => {
  if (timeoutMs === undefined) {
    return DEFAULT_TIMEOUT_MS;
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > MAX_TIMEOUT_MS) {
    throw refusal(
      { kind: "protocol", retryable: false, code: "invalid_timeout" },
      "request timeout",
      { uiDiagnostic: "The request timeout must be a positive integer in milliseconds" },
    );
  }
  return timeoutMs;
};

const withoutQuery = (url: URL): string => `${url.origin}${url.pathname}`;

const isAborted = (signal: AbortSignal | undefined): boolean => signal?.aborted === true;

const checkHostPermission = async (
  api: TransportApi,
  { request, signal, target }: Exchange,
): Promise<void> => {
  // Firefox rejects match patterns with a port. A pattern without one covers every port.
  const pattern = `${target.protocol}//${target.hostname}/*`;
  let isAllowed: boolean;
  try {
    isAllowed = await api.permissions.contains({ origins: [pattern] });
  } catch (error) {
    if (signal.aborted) {
      throw error;
    }
    throw refusal(
      { kind: "forbidden", retryable: false, code: "host_permission_check_failed" },
      "host permission check",
      {
        userMessage: `Не удалось проверить доступ к ${target.host}. Запрос не отправлен.`,
        uiDiagnostic: `Could not check the host permission for ${pattern}: ${safeDiagnostic(error, request)}`,
      },
    );
  }
  if (!isAllowed) {
    throw refusal(
      { kind: "forbidden", retryable: false, code: "host_permission" },
      "host permission",
      {
        userMessage: `Разреши расширению доступ к ${target.host} и повтори действие. Запрос не отправлен.`,
        uiDiagnostic: `No host permission for ${pattern}`,
      },
    );
  }
};

const ruleFailure = (error: unknown, { request, target }: Exchange): ProviderError =>
  refusal({ kind: "protocol", retryable: true, code: "connection_rule" }, "connection rule", {
    userMessage: `Браузер не дал настроить безопасное соединение с ${target.host}. Запрос не отправлен.`,
    uiDiagnostic: `Could not install the rules against repeated requests: ${safeDiagnostic(error, request)}`,
  });

const redirectFailure = ({ target }: Exchange): ProviderError =>
  refusal({ kind: "protocol", retryable: false, code: "redirect" }, "redirect", {
    userMessage: `Сервер ${target.host} перенаправил запрос на другой адрес. Проверь адрес сервера.`,
    uiDiagnostic: `Redirect from ${withoutQuery(target)}; the browser hides its status and location`,
  });

const receive = async (exchange: Exchange): Promise<HttpResponse> => {
  const { request, target, signal } = exchange;
  // A caller may have given up while the browser was answering the permission or rule call.
  signal.throwIfAborted();
  exchange.enter({ kind: "waiting_response" });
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
  exchange.enter({ kind: "reading_body", status: response.status });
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

const exchangeFailure = (
  error: unknown,
  {
    request,
    stage,
    target,
    timeoutMs,
  }: {
    readonly request: HttpRequest;
    readonly stage: Stage;
    readonly target: URL;
    readonly timeoutMs?: number;
  },
): ProviderError => {
  if (isProviderError(error)) {
    return error;
  }
  const stageText = describeStage(stage);
  if (timeoutMs !== undefined) {
    return providerError({ kind: "timeout", retryable: true }, "timeout", {
      timeoutMs,
      ...(isBeforeSend(stage) && {
        code: "before_send_timeout",
        userMessage: `Браузер не успел подготовить запрос к ${target.host}. Запрос не отправлен.`,
      }),
      uiDiagnostic: `Timeout after ${timeoutMs} ms while ${stageText}`,
    });
  }
  // The raw error stays out of `cause`: its text and stack can repeat the request URL.
  const diagnostic = safeDiagnostic(error, request);
  return providerError({ kind: "offline", retryable: true }, diagnostic, {
    uiDiagnostic: `${diagnostic} (while ${stageText})`,
  });
};

const installConnectionRule = async (
  rules: ReturnType<typeof createConnectionRules>,
  exchange: Exchange,
): Promise<void> => {
  exchange.enter({ kind: "installing_rule" });
  try {
    await rules.ensure(exchange.target.origin, exchange.signal);
  } catch (error) {
    if (exchange.signal.aborted) {
      throw error;
    }
    throw ruleFailure(error, exchange);
  }
};

/**
Sends requests to a judge straight from an extension page. It never repeats a request, and sends
nothing until the host permission is confirmed and the rules against browser repeats are in place.
*/
export const createExtTransport = ({ api, extensionOrigin }: ExtTransportOptions): Transport => {
  const rules = createConnectionRules(api, new URL(extensionOrigin));

  const run = async (exchange: Exchange): Promise<HttpResponse> => {
    exchange.signal.throwIfAborted();
    await checkHostPermission(api, exchange);
    exchange.signal.throwIfAborted();
    if (!rules.isInstalled(exchange.target.origin)) {
      await installConnectionRule(rules, exchange);
      // Access may have been revoked while the browser was installing the rules. Browser APIs
      // are not atomic, so re-checking right before fetch narrows rather than eliminates the race.
      exchange.signal.throwIfAborted();
      exchange.enter({ kind: "checking_permission" });
      await checkHostPermission(api, exchange);
    }
    return await receive(exchange);
  };

  return {
    kind: "ext",
    send: async (request, signal) => {
      if (isAborted(signal)) {
        throw new DOMException("Request aborted", "AbortError");
      }
      const target = parseTarget(request.url);
      const timeoutMs = resolveTimeoutMs(request.timeoutMs);
      const timeout = new AbortController();
      const timer = setTimeout(() => {
        timeout.abort();
      }, timeoutMs);
      const deadline = AbortSignal.any([timeout.signal, ...(signal === undefined ? [] : [signal])]);
      let stage: Stage = { kind: "checking_permission" };
      const enter = (next: Stage): void => {
        stage = next;
      };
      try {
        return await untilAborted(run({ request, target, signal: deadline, enter }), deadline);
      } catch (error) {
        throw isAborted(signal)
          ? new DOMException("Request aborted", "AbortError")
          : exchangeFailure(error, {
              request,
              stage,
              target,
              ...(timeout.signal.aborted && { timeoutMs }),
            });
      } finally {
        clearTimeout(timer);
      }
    },
  };
};
