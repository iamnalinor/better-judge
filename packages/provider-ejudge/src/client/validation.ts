import type { z } from "zod";

import { providerError, type ProviderError } from "@better-judge/contract";

export const malformed = (): ProviderError =>
  providerError({ kind: "protocol", retryable: false }, "invalid reply", {
    uiDiagnostic: "invalid reply",
  });
export function decode<T>(schema: z.ZodType<T>, value: unknown): T {
  const match = schema.safeParse(value);
  if (!match.success) {
    throw malformed();
  }
  return match.data;
}

export function numericId(value: string, canBeZero = false): string {
  if (
    typeof value !== "string" ||
    !/^(?:0|[1-9]\d*)$/u.test(value) ||
    (!canBeZero && value === "0") ||
    !Number.isSafeInteger(Number(value))
  ) {
    throw providerError({ kind: "protocol", retryable: false }, "invalid numeric identifier", {
      uiDiagnostic: "invalid numeric identifier",
    });
  }
  return value;
}

export function mediaType(header: null | string): string {
  return header?.split(";", 1)[0]?.trim().toLowerCase() ?? "";
}

export function entryUrl(instance: { readonly origin: string; readonly entryPath: string }): URL {
  const url = URL.parse(instance.entryPath, instance.origin);
  if (
    url?.origin !== instance.origin ||
    !["http:", "https:"].includes(url.protocol) ||
    url.username !== "" ||
    url.password !== ""
  ) {
    throw malformed();
  }
  url.search = "";
  url.hash = "";
  return url;
}

export function optional<K extends string, T>(key: K, value: T | undefined): Partial<Record<K, T>> {
  const out: Partial<Record<K, T>> = {};
  if (value !== undefined) {
    out[key] = value;
  }
  return out;
}
