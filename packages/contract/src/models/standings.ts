import type { ProblemId } from "../refs.ts";
import type { ProblemSummary } from "./problem.ts";
import type { Verdict } from "./verdict.ts";

export type StandingCell = {
  readonly problemId: ProblemId;
  readonly verdict?: Verdict;
  readonly score?: number;
};

export type StandingRow = {
  readonly displayName: string;
  readonly place?: string;
  readonly isCurrentUser: boolean;
  readonly solved?: number;
  readonly score?: number;
  readonly penalty?: number;
  readonly cells: readonly StandingCell[];
};

export type Standings = {
  readonly problems: readonly ProblemSummary[];
  readonly rows: readonly StandingRow[];
  readonly frozen: boolean;
  readonly virtual: boolean;
};
