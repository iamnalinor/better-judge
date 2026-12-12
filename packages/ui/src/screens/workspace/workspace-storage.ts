import type { ContestRef } from "@better-judge/contract";

export const workspaceKey = (
  kind: "draft" | "local-compile",
  { instance, contestId }: ContestRef,
  ...ids: readonly string[]
): string =>
  ["bj", kind, instance.origin, instance.entryPath, contestId, ...ids]
    .map((part) => encodeURIComponent(part))
    .join(":");

// The original demo used a single same-origin endpoint. Unscoped records on
// other hosts cannot be attributed to an instance and must stay untouched.
export const legacyWorkspaceKey = (key: string): null | string => {
  const [prefix, kind, origin, entryPath, ...ids] = key.split(":");
  return origin === encodeURIComponent(globalThis.origin) &&
    entryPath === encodeURIComponent("/ejudge/cgi-bin/new-client")
    ? [prefix, kind, origin, ...ids].join(":")
    : null;
};

export const readWorkspaceItem = (key: string): null | string => {
  const stored = localStorage.getItem(key);
  if (stored !== null) {
    return stored;
  }
  const legacy = legacyWorkspaceKey(key);
  return legacy === null ? null : localStorage.getItem(legacy);
};
