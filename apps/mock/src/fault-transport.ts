import { type HttpRequest, providerError, type Transport } from "@better-judge/contract";

import { type DevTweaksStore, sleepAbortable } from "./dev-tweaks.ts";

const ANONYMOUS_ACTIONS = new Set(["probe", "contest-info-json", "login-json", "logout"]);

const readAction = (req: HttpRequest): string => {
  if (req.body instanceof URLSearchParams) {
    return req.body.get("action") ?? "";
  }
  if (req.body instanceof FormData) {
    const raw = req.body.get("action");
    return typeof raw === "string" ? raw : "";
  }
  const parsed = URL.parse(req.url, "http://127.0.0.1");
  return parsed?.searchParams.get("action") ?? "probe";
};

const throwInjectedFault = (action: string, store: DevTweaksStore): void => {
  const tweaks = store.getSnapshot();
  if (tweaks.offline) {
    throw providerError({ kind: "offline", retryable: true }, new Error("Dev offline tweak"));
  }
  if (action === "login-json" && tweaks.authFault === "rateLimited") {
    throw providerError({ kind: "rateLimited", retryable: false }, new Error("Dev rate limit"), {
      httpStatus: 429,
    });
  }
  if (action === "login-json" && tweaks.authFault === "captcha") {
    throw providerError(
      { kind: "forbidden", retryable: false },
      new Error("Dev captcha challenge"),
      { reason: "CAPTCHA_REQUIRED", userMessage: "Требуется проверка браузера" },
    );
  }
  if (action === "submit-run" && tweaks.submitOutcomeUnknown) {
    throw providerError(
      { kind: "submitOutcomeUnknown", retryable: false },
      new Error("Dev submit outcome unknown"),
    );
  }
  if (ANONYMOUS_ACTIONS.has(action) || !tweaks.expireSession) {
    return;
  }
  store.set({ expireSession: false });
  throw providerError(
    { kind: "sessionExpired", retryable: true },
    new Error("Dev session expired"),
  );
};

/** Fault-injector Transport decorator driven by the dev workbench panel. */
export const createFaultTransport = (inner: Transport, store: DevTweaksStore): Transport => ({
  kind: inner.kind,
  send: async (req, signal) => {
    const { latencyMs } = store.getSnapshot();
    await sleepAbortable(latencyMs, signal);
    throwInjectedFault(readAction(req), store);
    return await inner.send(req, signal);
  },
});
