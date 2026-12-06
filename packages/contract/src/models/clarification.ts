export type ClarificationSummary = {
  readonly id: string;
  readonly subject: string;
  readonly sentAt: number;
};

export type Clarification = ClarificationSummary & { readonly body: string };
