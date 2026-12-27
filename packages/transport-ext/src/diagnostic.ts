import {
  diagnosticErrorText,
  type HttpRequest,
  redactDiagnosticSecrets,
} from "@better-judge/contract";

const SECRET_NAME = /pass|sid|secret|token|cookie|authorization/iu;

const secretForms = (value: string): readonly string[] => {
  // Lone surrogates make `encodeURIComponent` throw `URIError`; normalize for encoded variants
  // while keeping the raw string too.
  const safe = value.toWellFormed();
  return [value, encodeURIComponent(safe), new URLSearchParams([["v", safe]]).toString().slice(2)];
};

const requestSecrets = (request: HttpRequest): readonly string[] => {
  const secrets = new Set(
    [
      ...new URL(request.url).searchParams,
      ...(request.body ?? []),
      ...Object.entries(request.headers ?? {}),
    ]
      .filter(([name]) => SECRET_NAME.test(name))
      .flatMap(([, value]) =>
        typeof value === "string" && value !== "" ? secretForms(value) : [],
      ),
  );
  // Longest first so a shorter form cannot partially match inside an encoded variant.
  return [...secrets].toSorted((left, right) => right.length - left.length);
};

/** Browser error text for the user, without URL queries or credentials from the request. */
export const safeDiagnostic = (error: unknown, request?: HttpRequest): string => {
  let text = (diagnosticErrorText(error) ?? "Unknown error").replaceAll(
    /(\bhttps?:\/\/[^\s?#]*)[?#]\S*/giu,
    "$1",
  );
  const secrets = request === undefined ? [] : requestSecrets(request);
  for (const secret of secrets) {
    text = text.replaceAll(secret, "[скрыто]");
  }
  const safe = redactDiagnosticSecrets(text);
  return safe.trim() === "" ? "Unknown error" : safe;
};
