import type { ReactNode } from "react";

/** Text of a popup screen. Contest names and hosts can be long and have no spaces. */
export const Message = ({
  children,
  title,
}: {
  readonly children: ReactNode;
  readonly title: string;
}) => (
  <div role="status">
    <h1 className="m-0 line-clamp-3 text-subhead font-semibold wrap-anywhere text-ink">{title}</h1>
    <p className="m-0 mt-1 text-footnote wrap-anywhere text-muted">{children}</p>
  </div>
);
