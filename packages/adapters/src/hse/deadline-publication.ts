import {
  type DeadlineFailure,
  type DeadlinePublication,
  isProviderError,
} from "@better-judge/contract";

import type { ConfirmedGroup } from "./confirmed-homework.ts";
import type { SessionGroup } from "./load-session-group.ts";

import { PAGE_TIMEOUT_MS } from "./page-request.ts";

const pageFailure = (error: unknown): DeadlineFailure => {
  if (!isProviderError(error) || error.code === "unrecognized_page") {
    return { kind: "structure" };
  }
  if (error.httpStatus !== undefined) {
    return { kind: "http", status: error.httpStatus };
  }
  if (error.kind === "timeout") {
    return { kind: "timeout", timeoutMs: error.timeoutMs ?? PAGE_TIMEOUT_MS };
  }
  // The host and adapter already redacted this diagnostic. Omit the technical request context.
  const diagnostic = error.uiDiagnostic ?? error.kind;
  const request = error.requestDiagnostic;
  const suffix = request === undefined ? "" : ` on ${request.resource} by ${request.operation}`;
  const [detail = ""] = diagnostic.replace(suffix, "").split(" (while ", 1);
  const message = detail
    .replace(/^TypeError: /u, "")
    .trim()
    .replace(/\.$/u, "");
  return { kind: "network", message: message === "" ? error.kind : message };
};

type Snapshot = ReturnType<SessionGroup["snapshot"]>;
type Homework = ConfirmedGroup["homeworks"][number];

const reasonFor = (state: Snapshot, entry: Homework | undefined): DeadlineFailure | undefined => {
  if (state.version !== state.publishedVersion) {
    return pageFailure(state.error);
  }
  if (state.value === null) {
    return { kind: "absent" };
  }
  if (entry === undefined || entry.unlisted === true) {
    return state.value?.hasBrokenTabs === true ? { kind: "structure" } : undefined;
  }
  return entry.deadlineStale ? { kind: "date" } : undefined;
};

export function deadlinePublication(
  state: Snapshot,
  entry: Homework | undefined,
): DeadlinePublication | undefined {
  if (state.version === 0) {
    return;
  }
  const reason = reasonFor(state, entry);
  const confirmedAt = entry?.deadlineConfirmedAt;
  if (confirmedAt === undefined) {
    return reason === undefined ? undefined : { kind: "unknown", reason };
  }
  const kind = entry?.noDeadline === true ? "none" : "date";
  return reason === undefined
    ? { kind, confirmedAt, stale: false }
    : { kind, confirmedAt, stale: true, reason };
}
