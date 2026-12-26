/** One isolated origin: its own port, so its own connection pool and its own session rule. */
export type Scenario = {
  readonly name: string;
  readonly origin: string;
  /** Without the rule the test has to observe the browser repeating the POST. */
  readonly hasRule: boolean;
  /** Reads sent in parallel before the submission, to leave connections it could reuse. */
  readonly reads: number;
};

export type ExtensionConfig = {
  readonly resultUrl: string;
  readonly scenarios: readonly Scenario[];
  /** Answers normally: bodies, redirects, timeouts. */
  readonly plainOrigin: string;
  /** Turns off the browser's preconnects, which the rule cannot cover in Firefox. */
  readonly isPredictionDisabled: boolean;
  /** Has no host permission. */
  readonly foreignOrigin: string;
};

export type Outcome = {
  readonly name?: string;
  readonly kind?: string;
  readonly code?: string;
  readonly uiDiagnostic?: string;
  readonly status?: number;
};

export type PageReport = {
  readonly error?: string;
  readonly submissions: Readonly<Record<string, Outcome>>;
  readonly checks: Readonly<Record<string, unknown>>;
};

export const SUBMISSION = "action=submit-run&SID=0011&EJSID=ffee";
