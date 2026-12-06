import type { JSX, ReactNode } from "react";

export type EmptyProps = {
  readonly title: string;
  readonly action?: ReactNode;
  readonly compact?: boolean;
};

/** Empty state with a concise heading and an optional recovery action. */
export const Empty = ({ action, compact = false, title }: EmptyProps): JSX.Element => (
  <div
    className={`bj-fade-in flex flex-col items-center text-center ${compact ? "gap-2 px-6 py-10" : "gap-5 px-4 py-16"}`}
  >
    <h2
      className={`m-0 font-semibold ${compact ? "text-subhead text-muted" : "text-title3 text-ink"}`}
    >
      {title}
    </h2>
    {action}
  </div>
);
