export type ClarificationTime =
  | {
      /** Milliseconds since the Unix epoch. */
      readonly sentAt: number;
      readonly serverTime?: never;
    }
  | {
      readonly sentAt?: never;
      /** Display text supplied by the judge when its time zone is unknown. */
      readonly serverTime: { readonly text: string; readonly label: string };
    };

export type ClarificationSummary = ClarificationTime & {
  readonly id: string;
  readonly subject: string;
};

export type Clarification = ClarificationSummary & { readonly body: string };
