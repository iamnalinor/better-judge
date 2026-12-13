import type { Clarification, ClarificationSummary } from "./models/clarification.ts";
import type { ContestStatus, ContestSummary } from "./models/contest.ts";
import type { CustomRunResult } from "./models/custom-run.ts";
import type { UserIdentity } from "./models/identity.ts";
import type { PublishedCompilerOptions } from "./models/language.ts";
import type { ProblemDetails, ProblemSummary } from "./models/problem.ts";
import type {
  ByteRange,
  ProtocolDepth,
  RunDetails,
  RunFilter,
  RunSummary,
  TestDataKind,
} from "./models/run.ts";
import type { Standings } from "./models/standings.ts";
import type { Statement } from "./models/statement.ts";
import type { SubmitInput, SubmitReceipt } from "./models/submission.ts";
import type { ContestRef, ProblemId, RunId } from "./refs.ts";

type Load<T> = (signal?: AbortSignal) => Promise<T>;

/** Lets the catalog own retries for its required status read. */
export type RetryCatalogStatus = <T>(read: () => Promise<T>, signal?: AbortSignal) => Promise<T>;
type LoadStatus = (signal?: AbortSignal, shouldUseSingleAttempt?: true) => Promise<ContestStatus>;

export type ContestCatalogFeature = { readonly load: Load<readonly ContestSummary[]> };
export type StandingsFeature = {
  readonly load: (
    signal?: AbortSignal,
    knownProblems?: readonly ProblemSummary[],
  ) => Promise<Standings>;
  /** Optional check for a separately published table. */
  readonly isAvailable?: Load<boolean>;
};
export type VariantFeature = {
  readonly load: (
    signal?: AbortSignal,
    problems?: readonly ProblemSummary[],
  ) => Promise<readonly ProblemId[]>;
};
export type CompilerOptionsFeature = { readonly load: Load<readonly PublishedCompilerOptions[]> };

/**
Providers return every deadline, including past ones, with no guaranteed order. The UI sorts
by time and uses it to show upcoming deadlines, elapsed deadlines and time remaining.
The provider owns scoring tiers, penalties and formulas. New rules need only new
wording here, so the UI can present them without interpreting the scoring model.
*/
export type DeadlineNote = {
  /** Milliseconds since the Unix epoch. */
  readonly at: number;
  /** A missing ID makes this a contest-wide deadline. */
  readonly problemId?: ProblemId;
  /** Short nominative label in the UI language, displayed without inflection. */
  readonly title: string;
  /** Provider wording that explains the consequence for the participant. */
  readonly note?: string;
  /** After this moment submissions close, so the UI can explain a disabled submit action. */
  readonly blocksSubmission?: boolean;
};

export type DeadlinesFeature = { readonly load: Load<readonly DeadlineNote[]> };
export type ClarsFeature = {
  readonly list: Load<readonly ClarificationSummary[]>;
  readonly read: (id: string, signal?: AbortSignal) => Promise<Clarification>;
};

export type CustomRunFeature = {
  /** Check before offering custom input when availability differs between problems. */
  readonly supports?: (id: ProblemId) => boolean;
  readonly submit: (
    input: SubmitInput & { readonly stdin: string },
    signal?: AbortSignal,
  ) => Promise<string>;
  readonly result: (id: string, signal?: AbortSignal) => Promise<CustomRunResult>;
};

export type ContestSession = {
  readonly ref: ContestRef;
  readonly user: UserIdentity;
  readonly protocolDepth: ProtocolDepth;
  /** A catalog-only summary without per-problem scores or capability discovery. */
  readonly catalogStatus?: LoadStatus;
  /** Applies a catalog budget only to actual reads, so a cached opening status costs no extra attempt. */
  readonly readCatalogStatus?: (
    retry: RetryCatalogStatus,
    signal?: AbortSignal,
  ) => Promise<ContestStatus>;
  readonly status: LoadStatus;
  readonly problem: (id: ProblemId, signal?: AbortSignal) => Promise<ProblemDetails>;
  readonly statement: (id: ProblemId, signal?: AbortSignal) => Promise<Statement>;
  readonly attachment: (id: ProblemId, file: string, signal?: AbortSignal) => Promise<Blob>;
  readonly submit: (input: SubmitInput, signal?: AbortSignal) => Promise<SubmitReceipt>;
  readonly runs: (filter: RunFilter, signal?: AbortSignal) => Promise<readonly RunSummary[]>;
  readonly run: (id: RunId, signal?: AbortSignal) => Promise<RunDetails>;
  readonly runTest?: (
    ...args: readonly [
      id: RunId,
      testNum: number,
      kind: TestDataKind,
      range?: ByteRange,
      signal?: AbortSignal,
    ]
  ) => Promise<Uint8Array>;
  readonly logout: Load<void>;
  readonly standings?: StandingsFeature;
  readonly customRun?: CustomRunFeature;
  readonly clars?: ClarsFeature;
  readonly deadlines?: DeadlinesFeature;
  readonly compilerOptions?: CompilerOptionsFeature;
  readonly variant?: VariantFeature;
};
