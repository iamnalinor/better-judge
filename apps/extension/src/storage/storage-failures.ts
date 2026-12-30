import { safeDiagnostic } from "@better-judge/transport-ext";

import { ACCOUNT_KEY_PREFIX, APP_PREFIX, THEME_KEY } from "../domain/app-keys.ts";

// Never put a storage key (which can include a server and user id) in diagnostics.
const dataKind = (name: string): string => {
  if (name === THEME_KEY) {
    return "theme";
  }
  if (name.startsWith(ACCOUNT_KEY_PREFIX)) {
    return "account";
  }
  if (name.startsWith("bj:draft:")) {
    return name.endsWith(":tests") ? "tests" : "draft";
  }
  for (const kind of ["last-problem", "local-compile", "workspace-split"]) {
    if (name === `bj:${kind}` || name.startsWith(`bj:${kind}:`)) {
      return kind;
    }
  }
  return "app";
};

export type StorageFailure = { readonly operation: string; readonly cause: string };

export const storageFailure = (
  key: string,
  action: "get" | "remove" | "set",
  error: unknown,
): StorageFailure => ({
  operation: `${dataKind(key.slice(APP_PREFIX.length))} storage.local.${action}`,
  cause: safeDiagnostic(error),
});

/** Refused user content is protected by the document's unload guard instead of a panel. */
export const writeFailure = (
  key: string,
  value: null | string,
  error: unknown,
): StorageFailure | undefined => {
  if (key.startsWith(`${APP_PREFIX}bj:draft:`) || key.startsWith(`${APP_PREFIX}bj:question:`)) {
    return undefined;
  }
  return storageFailure(key, value === null ? "remove" : "set", error);
};

export const failureSummary = (failures: Iterable<StorageFailure>): string | undefined => {
  const groups = new Map<string, Set<string>>();
  for (const { cause, operation } of failures) {
    const operations = groups.get(cause) ?? new Set<string>();
    operations.add(operation);
    groups.set(cause, operations);
  }
  return groups.size === 0
    ? undefined
    : [...groups]
        .map(([cause, operations]) => `${[...operations].join(", ")}: ${cause}`)
        .join("\n");
};
