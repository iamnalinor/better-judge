import type { ContestRef } from "@better-judge/contract";

export const workspaceKey = (
  kind: "draft" | "local-compile" | "question",
  { instance, contestId }: ContestRef,
  ...ids: readonly string[]
): string =>
  ["bj", kind, instance.origin, instance.entryPath, contestId, ...ids]
    .map((part) => encodeURIComponent(part))
    .join(":");

export const readWorkspaceItem = (key: string): null | string => localStorage.getItem(key);
