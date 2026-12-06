import type { LanguageId, ProblemId, RunId } from "../refs.ts";

export type SubmitInput = {
  readonly problemId: ProblemId;
  readonly languageId: LanguageId;
  readonly source: string;
};

/** Acknowledges one submission. Repeating submit may create another run. */
export type SubmitReceipt = { readonly runId: RunId };
