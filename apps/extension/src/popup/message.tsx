import type { ReactNode } from "react";

/** Text of a popup screen. Contest names and hosts can be long and have no spaces. */
export const Message = ({
  children,
  title,
}: {
  readonly children: ReactNode;
  readonly title: string;
}) => (
  <div>
    <h1 className="m-0 text-subhead font-semibold text-ink line-clamp-3 wrap-anywhere">{title}</h1>
    <p className="m-0 mt-1 text-footnote text-muted wrap-anywhere">{children}</p>
  </div>
);
