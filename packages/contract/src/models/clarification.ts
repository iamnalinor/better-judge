export type ClarificationTime =
  | {
      /** Milliseconds since the Unix epoch. */
      readonly sentAt: number;
      readonly serverTime?: never;
    }
  | {
      readonly sentAt?: never;
      /** Judge-local wall clock without a UTC offset. The viewer supplies the localized label. */
      readonly serverTime: { readonly text: string };
    };

export type ClarificationSummary = ClarificationTime & {
  readonly id: string;
  readonly subject: string;
};

export type Clarification = ClarificationSummary & { readonly body: string };
