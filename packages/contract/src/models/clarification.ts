export type ClarificationSummary = {
  readonly id: string;
  readonly subject: string;
  /** Milliseconds since the Unix epoch. */
  readonly sentAt: number;
};

export type Clarification = ClarificationSummary & { readonly body: string };
