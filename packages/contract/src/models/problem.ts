import type { LanguageId, ProblemId, RunId } from "../refs.ts";
import type { SampleTest } from "./statement.ts";

export type ProblemSummary = {
  readonly id: ProblemId;
  readonly shortName: string;
  readonly title?: string;
};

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
  readonly solved?: boolean;
  readonly attempts?: number;
  readonly bestRun?: RunId;
  readonly bestScore?: number;
  /** Deadlines are Unix milliseconds. The penalty is the current loss in points. */
  readonly deadline?: number;
  readonly nextSoftDeadline?: number;
  readonly datePenalty?: number;
};
