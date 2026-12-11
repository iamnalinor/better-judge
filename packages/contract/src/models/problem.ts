import type { LanguageId, ProblemId, RunId } from "../refs.ts";
import type { SampleTest } from "./statement.ts";

export type ProblemSummary = {
  readonly id: ProblemId;
  readonly shortName: string;
  readonly title?: string;
  /** Participant's credited result, independent of the latest submission. */
  readonly solved?: boolean;
  readonly bestRun?: RunId;
  readonly bestScore?: number;
  readonly fullScore?: number;
};

/** Replace the entire result. A server may omit fields that are now zero or false. */
export const withProblemResult = (
  { id, shortName, title }: ProblemSummary,
  { solved, bestRun, bestScore, fullScore }: ProblemSummary,
): ProblemSummary => ({
  id,
  shortName,
  ...(title !== undefined && { title }),
  ...(solved !== undefined && { solved }),
  ...(bestRun !== undefined && { bestRun }),
  ...(bestScore !== undefined && { bestScore }),
  ...(fullScore !== undefined && { fullScore }),
});

export type ResourceLimits = {
  readonly timeMs?: number;
  readonly memoryBytes?: number;
};

export type ProblemDetails = ProblemSummary & {
  readonly limits: ResourceLimits;
  readonly languages: readonly LanguageId[];
  readonly samples?: readonly SampleTest[];
  readonly viewable: boolean;
  readonly submittable: boolean;
  readonly attempts?: number;
};
