import { z } from "zod";

import {
  type ContestSession,
  type CustomRunFeature,
  type ProblemId,
  providerError,
  runId,
  type RunSummary,
  type SubmitInput,
} from "@better-judge/contract";

import type { Client } from "../client/ejudge-client.ts";

import { decode, numericId } from "../client/validation.ts";
import { decodeRuns } from "../decode/runs.ts";
import { decodeCustom } from "../decode/submission.ts";

const receiptSchema = z.object({ run_id: z.int().nonnegative() }).loose();
const customIdSchema = z.object({ submit_id: z.int().positive() }).loose();
function form(input: SubmitInput): FormData {
  const body = new FormData();
  body.set("prob_id", numericId(input.problemId));
  body.set("lang_id", numericId(input.languageId));
  body.set("file", new Blob([input.source], { type: "text/plain" }), "solution");
  return body;
}

export function submissions(api: Client): Pick<ContestSession, "runs" | "submit"> {
  return {
    submit: async (input, signal) =>
      await api.json(
        { action: "submit-run", params: form(input) },
        (r) => ({
          runId: runId(String(decode(receiptSchema, r.result).run_id)),
        }),
        signal,
      ),
    runs: async (filter, signal) =>
      await api.json(
        {
          action: "list-runs-json",
          params: filter.problemId === undefined ? {} : { prob_id: numericId(filter.problemId) },
        },
        (r) => decodeRuns(r.result),
        signal,
      ),
  };
}

export function customRun(api: Client, isSupported: (id: ProblemId) => boolean): CustomRunFeature {
  return {
    supports: isSupported,
    submit: async (input, signal) => {
      const body = form(input);
      if (!isSupported(input.problemId)) {
        throw providerError({ kind: "forbidden", retryable: false }, "custom input unavailable", {
          reason: "CUSTOM_RUN_UNAVAILABLE",
          userMessage: "Запуск со своим вводом для этой задачи недоступен.",
        });
      }
      body.set("file_input", new Blob([input.stdin], { type: "text/plain" }), "input.txt");
      return await api.json(
        { action: "submit-run-input", params: body },
        (r) => String(decode(customIdSchema, r.result).submit_id),
        signal,
      );
    },
    result: async (id, signal) =>
      await api.json(
        { action: "get-submit", params: { submit_id: numericId(id) } },
        (r) => decodeCustom(r.result),
        signal,
      ),
  };
}

export async function reconcileSubmit(
  session: Pick<ContestSession, "runs">,
  window: { readonly problemId: ProblemId; readonly from: number; readonly to: number },
  signal?: AbortSignal,
): Promise<readonly RunSummary[]> {
  const runs = await session.runs({ problemId: window.problemId }, signal);
  // list-runs timestamps have only second precision.
  return runs.filter(
    (r) =>
      r.problemId === window.problemId &&
      r.submittedAt >= Math.floor(window.from / 1000) * 1000 &&
      r.submittedAt <= window.to,
  );
}
