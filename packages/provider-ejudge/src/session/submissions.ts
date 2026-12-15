import { z } from "zod";

import {
  type ContestSession,
  type ProblemId,
  runId,
  type RunSummary,
  type SubmitInput,
} from "@better-judge/contract";

import type { Client } from "../client/ejudge-client.ts";

import { decode, numericId } from "../client/validation.ts";
import { decodeRuns } from "../decode/runs.ts";

const receiptSchema = z.object({ run_id: z.int().nonnegative() }).loose();

function form(input: SubmitInput): FormData {
  const body = new FormData();
  body.set("prob_id", numericId(input.problemId));
  body.set("lang_id", numericId(input.languageId));
  body.set("file", new Blob([input.source], { type: "text/plain" }), "solution");
  return body;
}

export function submissions(
  api: Client,
  onSubmit?: () => void,
): Pick<ContestSession, "runs" | "submit"> {
  return {
    submit: async (input, signal) => {
      const receipt = await api.json(
        { action: "submit-run", params: form(input) },
        (r) => ({
          runId: runId(String(decode(receiptSchema, r.result).run_id)),
        }),
        signal,
      );
      onSubmit?.();
      return receipt;
    },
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
