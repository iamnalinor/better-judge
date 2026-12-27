import type { ProviderError } from "../errors.ts";
import type { LanguageId, ProblemId, RunId } from "../refs.ts";
import type { Verdict } from "./verdict.ts";

export type RunFilter = { readonly problemId?: ProblemId };
export type RunSummary = {
  readonly id: RunId;
  readonly problemId: ProblemId;
  /** Milliseconds since the Unix epoch. */
  readonly submittedAt: number;
  readonly verdict: Verdict;
  readonly languageId?: LanguageId;
  readonly timeMs?: number;
  readonly memoryBytes?: number;
  readonly failedTest?: number;
  readonly passedTests?: number;
  readonly score?: number;
  /** Site display policy for the submission. */
  readonly showScores?: false;
};

export type TestDataKind = "answer" | "args" | "checker" | "input" | "output" | "stderr";
export type ByteRange = { readonly offset?: number; readonly length?: number };
export type TestData = {
  readonly sizeBytes?: number;
  readonly binary?: boolean;
  readonly tooLarge?: boolean;
  /** May be a prefix even when its length is smaller than the full file. */
  readonly preview?: string;
};

export type RunTestSummary = {
  readonly number: number;
  readonly verdict: Verdict;
  readonly timeMs?: number;
  readonly memoryBytes?: number;
  readonly score?: number;
  readonly comment?: string;
};

type TestWithData = RunTestSummary & {
  readonly data?: Readonly<Partial<Record<TestDataKind, TestData>>>;
};

type RunProtocol =
  | { readonly protocolDepth: "testData"; readonly tests: readonly TestWithData[] }
  | { readonly protocolDepth: "tests"; readonly tests: readonly RunTestSummary[] }
  | { readonly protocolDepth: "verdict" };

export type ProtocolDepth = RunProtocol["protocolDepth"];
export type RunDetails = RunProtocol &
  RunSummary & {
    readonly compilerLog?: string;
    readonly source?: string;
    /** Sanitized failure from reading the source while keeping the verdict usable. */
    readonly sourceError?: ProviderError;
  };
