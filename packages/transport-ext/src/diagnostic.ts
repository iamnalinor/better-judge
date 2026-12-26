import {
  diagnosticErrorText,
  type HttpRequest,
  redactDiagnosticSecrets,
} from "@better-judge/contract";

const SECRET_NAME = /pass|sid|secret|token|cookie|authorization/iu;

const requestSecrets = (request: HttpRequest): readonly string[] =>
  [
    ...new URL(request.url).searchParams,
    ...(request.body ?? []),
    ...Object.entries(request.headers ?? {}),
  ]
    .filter(([name]) => SECRET_NAME.test(name))
    .flatMap(([, value]) =>
      typeof value === "string" && value !== "" ? [value, encodeURIComponent(value)] : [],
    );

/** Browser error text for the user, without URL queries or credentials from the request. */
export const safeDiagnostic = (error: unknown, request: HttpRequest): string => {
  let text = (diagnosticErrorText(error) ?? "Unknown error").replaceAll(
    /(\bhttps?:\/\/[^\s?#]*)[?#]\S*/giu,
    "$1",
  );
  for (const secret of requestSecrets(request)) {
    text = text.replaceAll(secret, "[скрыто]");
  }
  return redactDiagnosticSecrets(text);
};
