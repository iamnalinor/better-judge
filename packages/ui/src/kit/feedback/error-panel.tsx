import { type JSX, type ReactNode, useRef, useState } from "react";

import { useMessages } from "../../i18n/messages.ts";
import { LAYOUT_PAGE } from "../primitives/brand.tsx";
import { CopyIcon } from "../primitives/copy-icon.tsx";
import { ChevronDown } from "../primitives/icons.tsx";

export const ERROR_PAGE_LAYOUT: string = [
  LAYOUT_PAGE,
  "grid flex-1 grid-cols-[minmax(0,1fr)] items-center",
].join(" ");

export type ErrorPanelProps = {
  readonly title: string;
  readonly description?: string;
  readonly summary?: string;
  readonly copyText?: string;
  readonly detail?: string;
  readonly actions?: ReactNode;
  readonly compact?: boolean;
};

const ErrorDetailFold = ({ detail }: { readonly detail: string }): JSX.Element => {
  const m = useMessages();
  const [open, setOpen] = useState(false);
  return (
    <div className="border-t border-rule">
      <button
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 border-0 bg-transparent px-3.5 py-2 text-caption font-semibold text-muted hover:bg-wash hover:text-ink"
        onClick={() => {
          setOpen((prev) => !prev);
        }}
        type="button"
      >
        <span>{m.details}</span>
        <span className={`flex transition-transform duration-200 ${open ? "rotate-180" : ""}`}>
          <ChevronDown size={14} />
        </span>
      </button>
      <div aria-hidden={!open} className="bj-note" data-open={open}>
        <div className="min-h-0 overflow-hidden">
          <pre className="m-0 max-h-56 overflow-auto border-t border-rule bg-wash2 px-3.5 py-2.5 font-mono text-caption leading-[18px] text-muted">
            {detail}
          </pre>
        </div>
      </div>
    </div>
  );
};

const ErrorSummaryBox = ({
  copyText,
  detail,
  summary,
}: {
  readonly copyText: string | undefined;
  readonly detail?: string;
  readonly summary?: string;
}): JSX.Element => {
  const m = useMessages();
  const summaryRef = useRef<HTMLElement>(null);
  const base = copyText ?? summary ?? "";
  const text = detail === undefined ? base : `${base}\n\n${detail}`;

  return (
    <div className="mt-5 w-full max-w-[560px] overflow-hidden rounded-lg border border-rule bg-card text-left">
      {summary !== undefined && summary.length > 0 && (
        <div className="flex items-start justify-between gap-2 px-3.5 py-2.5">
          <code
            className="min-w-0 flex-1 font-mono text-footnote/5 wrap-break-word whitespace-pre-wrap text-bad"
            ref={summaryRef}
          >
            {summary}
          </code>
          <CopyIcon copySource={summaryRef} text={text} title={m.copyError} variant="error-panel" />
        </div>
      )}
      {detail !== undefined && detail.length > 0 && <ErrorDetailFold detail={detail} />}
    </div>
  );
};

const hasText = (value: string | undefined): boolean => (value?.length ?? 0) > 0;

/** Displays a concrete failure cause with copy support and optional collapsible detail. */
export const ErrorPanel = ({
  actions,
  compact = false,
  copyText,
  description,
  detail,
  summary,
  title,
}: ErrorPanelProps): JSX.Element => {
  const hasTechnical = hasText(summary) || hasText(detail);

  return (
    <div
      className={`flex w-full min-w-0 flex-col items-center text-center ${compact ? "py-4" : "py-12"}`}
      role="alert"
    >
      <h1 className="m-0 text-title3 font-semibold text-ink">{title}</h1>
      {hasText(description) && (
        <p className="m-0 mt-2 max-w-[520px] text-subhead text-muted">{description}</p>
      )}
      {hasTechnical && (
        <ErrorSummaryBox
          copyText={copyText}
          {...(detail !== undefined && { detail })}
          {...(summary !== undefined && { summary })}
        />
      )}
      {actions !== undefined && (
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">{actions}</div>
      )}
    </div>
  );
};
