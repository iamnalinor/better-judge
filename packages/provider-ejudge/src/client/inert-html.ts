import { providerError, type ProviderError } from "@better-judge/contract";

export function domUnavailable(): ProviderError {
  return providerError({ kind: "protocol", retryable: false }, "DOM unavailable", {
    reason: "DOM_UNAVAILABLE",
    userMessage: "Для чтения страницы eJudge нужен браузер с поддержкой DOM.",
  });
}

export function browserDocument(): Document {
  if (typeof document === "undefined") {
    throw domUnavailable();
  }
  return document;
}

/** Template contents let us inspect participant forms without fetching linked resources. */
export function inertHtml(markup: string): DocumentFragment {
  const template = browserDocument().createElement("template");
  template.innerHTML = markup;
  return template.content;
}
