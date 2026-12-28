import { safeDiagnostic } from "@better-judge/transport-ext";

import type { OpenTabsApi } from "./open-tabs.ts";

import { diagnostic } from "../domain/diagnostic.ts";
import { type Answer, isRecord } from "../domain/messages.ts";
import { failureSummary, type StorageFailure } from "../storage/storage-failures.ts";

export const createErrors = (api: Pick<OpenTabsApi, "tabs">) => {
  let pending: string | undefined;
  const failures = new Map<string, StorageFailure>();
  const errors = new Map<number, string>();
  return {
    report: (error: unknown) => {
      pending = safeDiagnostic(error);
    },
    reportWrite: (id: string, failure?: StorageFailure) => {
      if (failure === undefined) {
        failures.delete(id);
      } else {
        failures.set(id, failure);
      }
    },
    reportTab: (tabId: number, error: unknown) => {
      errors.set(tabId, safeDiagnostic(error));
    },
    take: async (): Promise<Answer> => {
      if (pending !== undefined || failures.size > 0) {
        const error = [pending, failureSummary(failures.values())].filter(Boolean).join("\n");
        failures.clear();
        pending = undefined;
        return { error };
      }
      const [tab] = await api.tabs.query({ active: true, lastFocusedWindow: true });
      const id = tab?.id;
      if (id === undefined) {
        return true;
      }
      const error = errors.get(id);
      errors.delete(id);
      return error === undefined ? true : { error };
    },
  };
};

export type Errors = ReturnType<typeof createErrors>;

export const reply = async (
  respond: (answer: Answer) => void,
  operation: string,
  result: Promise<Answer>,
): Promise<void> => {
  try {
    respond(await result);
  } catch (error) {
    respond({
      error:
        operation === "app-write" || operation === "first-sign-in"
          ? safeDiagnostic(error)
          : diagnostic(operation, error),
    });
  }
};

export const hasRecordedFailure = (
  errors: Errors,
  sender: { readonly tab?: { readonly id?: number | undefined } },
  message: unknown,
): boolean => {
  if (
    isRecord(message) &&
    message["type"] === "startup-error" &&
    sender.tab?.id !== undefined &&
    typeof message["error"] === "string"
  ) {
    errors.reportTab(sender.tab.id, message["error"]);
    return true;
  }
  return false;
};
