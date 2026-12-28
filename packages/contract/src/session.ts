import type {
  Clarification,
  ClarificationList,
  ClarificationQuestion,
} from "./models/clarification.ts";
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
/** The catalog's read: the contest summary alone, one request per attempt, repeated by the caller's rule. */
export type SummaryRequest = { readonly retry: RetryCatalogStatus };
export type StatusRequest = {
  readonly signal?: AbortSignal | undefined;
  readonly summary?: SummaryRequest;
};
type LoadStatus = (request?: StatusRequest) => Promise<ContestStatus>;

type PublicationFreshness = { readonly confirmedAt: number; readonly stale: boolean };

export type DeadlineFailure =
  | { readonly kind: "absent" | "date" | "structure" }
  | { readonly kind: "http"; readonly status: number }
  | { readonly kind: "network"; readonly message: string }
  | { readonly kind: "timeout"; readonly timeoutMs: number };

/** Absent while loading or when a readable publication does not list the contest. */
export type DeadlinePublication =
  | ({ readonly kind: "date" | "none"; readonly confirmedAt: number } & (
      | { readonly stale: false }
      | { readonly stale: true; readonly reason: DeadlineFailure }
    ))
  | { readonly kind: "unknown"; readonly reason: DeadlineFailure };

export type ContestCatalogFeature = {
  readonly load: Load<readonly ContestSummary[]>;
  /** A publication may identify a course contest without confirming its title. */
  readonly useNativeTitleIfEmpty?: boolean;
};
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
  /** Present only for deadlines from a separate publication, never for native judge notes. */
  readonly publication?: PublicationFreshness;
  /** Milliseconds since the Unix epoch. */
  readonly at: number;
  /** A missing ID makes this a contest-wide deadline. */
  readonly problemId?: ProblemId;
  /** Short nominative label in the UI language, displayed without inflection. */
  readonly title: string;
  /** Provider wording that explains the consequence for the participant. */
  readonly note?: string;
  /** Site-specific absolute date for deadline labels and catalog tables. */
  readonly formatDate?: (style: "full" | "long" | "short") => string;
  /** Ready-to-render header text supplied by a site adapter; keeps `at` for the catalog. */
  readonly headerLabel?: string;
  /** Dynamic header formatter for time-dependent stages (for example penalty tiers); overrides `headerLabel`. */
  readonly formatHeaderLabel?: (nowMs: number) => string | undefined;
  /** After this moment submissions close, so the UI can explain a disabled submit action. */
  readonly blocksSubmission?: boolean;
};

export type DeadlinesFeature = { readonly load: Load<readonly DeadlineNote[]> };
export type ClarsFeature = {
  readonly list: Load<ClarificationList>;
  /** Marks a message from the jury as read on the judge. */
  readonly read: (id: string, signal?: AbortSignal) => Promise<Clarification>;
  /**
  Sends the question at most once. After a lost reply the provider looks for the question itself:
  it resolves when the question has arrived, rejects with `submitOutcomeUnknown` when that cannot be
  told, and with any other error when nothing was created.
  */
  readonly ask?: (
    question: ClarificationQuestion,
    signal?: AbortSignal,
    /** Awaited with the fresh list immediately before the single send. A rejection cancels the send. */
    beforeSend?: (ids: readonly string[]) => Promise<void> | void,
  ) => Promise<void>;
  /** The judge stores a subject apart from the text, so the form may offer it. */
  readonly hasSubject?: boolean;
  /** The question exceeds the judge's usual limit. The contest can set its own, so this is a hint. */
  readonly isLikelyTooLong?: (question: ClarificationQuestion) => boolean;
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
  // The contest status with every problem's result. With a `summary` it is the contest summary alone,
  // read in one attempt and repeated by the caller's rule. A session that defers discovery hands the
  // summary read at opening to the first caller, so that one costs no request.
  readonly status: LoadStatus;
  // Problem results are read by the first full status read instead of at opening. The catalog opens
  // contests this way, so results absent from the summary are no sign of a failure.
  readonly hasDeferredDiscovery?: true;
  readonly problem: (id: ProblemId, signal?: AbortSignal) => Promise<ProblemDetails>;
  readonly statement: (id: ProblemId, signal?: AbortSignal) => Promise<Statement>;
  readonly attachment: (id: ProblemId, file: string, signal?: AbortSignal) => Promise<Blob>;
  readonly submit: (input: SubmitInput, signal?: AbortSignal) => Promise<SubmitReceipt>;
  readonly runs: (filter: RunFilter, signal?: AbortSignal) => Promise<readonly RunSummary[]>;
  readonly run: (
    id: RunId,
    request?: AbortSignal | { readonly includeSource?: boolean; readonly signal?: AbortSignal },
  ) => Promise<RunDetails>;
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
  /** A separate, shared source for the variant, results and fallback deadlines. */
  readonly publication?: {
    readonly subscribe: (listener: () => void) => () => void;
    readonly snapshot: () =>
      | undefined
      | {
          readonly version: number;
          readonly publishedVersion: number;
          readonly variant?: PublicationFreshness;
          readonly deadline?: DeadlinePublication;
          /** A failed refresh can leave the previously published table visible. */
          readonly standingsFailure?: { readonly error: unknown };
        };
    readonly selectDeadlines: (loaded: readonly DeadlineNote[]) => readonly DeadlineNote[];
    readonly retry: () => Promise<void>;
  };
  readonly standings?: StandingsFeature;
  readonly customRun?: CustomRunFeature;
  readonly clars?: ClarsFeature;
  readonly deadlines?: DeadlinesFeature;
  readonly compilerOptions?: CompilerOptionsFeature;
  readonly variant?: VariantFeature;
};

/** Whether problem results are read by the first full status read instead of at opening. */
export const hasDeferredDiscovery = (session: ContestSession | undefined): boolean =>
  session?.hasDeferredDiscovery === true;
