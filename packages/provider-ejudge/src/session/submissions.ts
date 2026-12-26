import { z } from "zod";

import {
  type ContestSession,
  isProviderError,
  type ProblemId,
  type RunId,
  runId,
  type RunSummary,
  type SubmitInput,
  type SubmitReceipt,
} from "@better-judge/contract";

import type { Client } from "../client/ejudge-client.ts";

import { decode, numericId } from "../client/validation.ts";
import { decodeRuns } from "../decode/runs.ts";
import { type LostSubmission, recoverSubmission } from "./submit-recovery.ts";

const receiptSchema = z.object({ run_id: z.int().nonnegative() }).loose();

function form(input: SubmitInput): FormData {
  const body = new FormData();
  body.set("prob_id", numericId(input.problemId));
  body.set("lang_id", numericId(input.languageId));
  body.set("file", new Blob([input.source], { type: "text/plain" }), "solution");
  return body;
}

const DUPLICATE_NOTES = {
  absent: "Такое же решение уже отправлено раньше, повторная посылка не создана",
  unknown: "Такое же решение уже есть на сервере. Проверь список посылок.",
};

/**
A browser can repeat a POST after the server has read it. The page then sees only a duplicate rejection
or a network error, although the first copy created a run.
*/
async function recoveredReceipt(
  api: Client,
  { failure, ...attempt }: Omit<LostSubmission, "isDuplicate"> & { readonly failure: unknown },
  signal?: AbortSignal,
): Promise<SubmitReceipt> {
  if (!isProviderError(failure)) {
    throw failure;
  }
  const isDuplicate = failure.code === "ERR_DUPLICATE_SUBMIT";
  if (!isDuplicate && failure.kind !== "submitOutcomeUnknown") {
    throw failure;
  }
  const recovery = await recoverSubmission(api, { ...attempt, isDuplicate }, signal);
  if (recovery.kind === "found") {
    return { runId: recovery.runId };
  }
  throw isDuplicate
    ? Object.assign(failure, { userMessage: DUPLICATE_NOTES[recovery.kind] })
    : failure;
}

export function submissions(
  api: Client,
  onSubmit?: () => void,
): Pick<ContestSession, "runs" | "submit"> {
  const listed = new Set<RunId>();
  const returned = new Set<RunId>();
  return {
    submit: async (input, signal) => {
      const params = form(input);
      const before = new Set(listed);
      const startedAt = performance.now();
      let receipt: SubmitReceipt;
      try {
        receipt = await api.json(
          { action: "submit-run", params },
          (r) => ({
            runId: runId(String(decode(receiptSchema, r.result).run_id)),
          }),
          signal,
        );
      } catch (error) {
        receipt = await recoveredReceipt(
          api,
          {
            failure: error,
            input,
            startedAt,
            isTaken: (id) => before.has(id) || returned.has(id),
          },
          signal,
        );
      }
      returned.add(receipt.runId);
      onSubmit?.();
      return receipt;
    },
    runs: async (filter, signal) => {
      const runs = await api.json(
        {
          action: "list-runs-json",
          params: filter.problemId === undefined ? {} : { prob_id: numericId(filter.problemId) },
        },
        (r) => decodeRuns(r.result),
        signal,
      );
      for (const run of runs) {
        listed.add(run.id);
      }
      return runs;
    },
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
