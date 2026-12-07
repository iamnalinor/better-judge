import { type JSX, type ReactNode, useEffect, useRef, useState } from "react";

import { Check, ChevronDown, Copy } from "../primitives/icons.tsx";

export type ErrorPanelProps = {
  readonly title: string;
  readonly description?: string;
  readonly summary?: string;
  readonly detail?: string;
  readonly actions?: ReactNode;
};

const COPY_RESET_MS = 1600;
const COPY_STATUS_TEXT = {
  copied: "Скопировано",
  failed: "Не удалось скопировать ошибку",
} as const;

const ErrorDetailFold = ({ detail }: { readonly detail: string }): JSX.Element => {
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
        <span>Подробности</span>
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

const useCopyError = (summary?: string, detail?: string) => {
  const [copyStatus, setCopyStatus] = useState<"copied" | "failed" | null>(null);
  const timerRef = useRef<null | ReturnType<typeof setTimeout>>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = async (): Promise<void> => {
    const base = summary ?? "";
    const text = detail === undefined ? base : `${base}\n\n${detail}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => {
      setCopyStatus(null);
      timerRef.current = null;
    }, COPY_RESET_MS);
  };

  return { copyStatus, handleCopy };
};

const ErrorSummaryBox = ({
  detail,
  summary,
}: {
  readonly detail?: string;
  readonly summary?: string;
}): JSX.Element => {
  const { copyStatus, handleCopy } = useCopyError(summary, detail);
  const isCopied = copyStatus === "copied";
  const copyLabel = isCopied ? COPY_STATUS_TEXT.copied : "Скопировать ошибку";

  return (
    <div className="mt-5 w-full max-w-[560px] overflow-hidden rounded-lg border border-rule bg-card text-left">
      {summary !== undefined && summary.length > 0 && (
        <>
          <div className="flex items-start justify-between gap-2 px-3.5 py-2.5">
            <code className="min-w-0 flex-1 font-mono text-footnote/5 wrap-break-word text-bad">
              {summary}
            </code>
            <button
              aria-label={copyLabel}
              className="bj-press hit-44 relative flex size-7 shrink-0 items-center justify-center rounded-md border-0 bg-transparent text-muted hover:bg-wash hover:text-ink"
              onClick={async () => {
                await handleCopy();
              }}
              title={copyLabel}
              type="button"
            >
              {isCopied ? <Check size={14} /> : <Copy size={14} />}
            </button>
          </div>
          <div
            className={copyStatus === "failed" ? "px-3.5 pb-2.5 text-footnote text-bad" : "sr-only"}
            role="status"
          >
            {copyStatus === null ? "" : COPY_STATUS_TEXT[copyStatus]}
          </div>
        </>
      )}
      {detail !== undefined && detail.length > 0 && <ErrorDetailFold detail={detail} />}
    </div>
  );
};

/** Displays a concrete failure cause with copy support and an optional collapsible stack trace. */
export const ErrorPanel = ({
  actions,
  description,
  detail,
  summary,
  title,
}: ErrorPanelProps): JSX.Element => {
  const hasTechnical =
    (summary !== undefined && summary.length > 0) || (detail !== undefined && detail.length > 0);

  return (
    <div className="flex flex-col items-center py-12 text-center" role="alert">
      <h1 className="m-0 text-title3 font-semibold text-ink">{title}</h1>
      {description !== undefined && description.length > 0 && (
        <p className="m-0 mt-2 max-w-[520px] text-subhead text-muted">{description}</p>
      )}
<<<<<<< HEAD
      {hasTechnical && (
        <ErrorSummaryBox
          {...(detail !== undefined && { detail })}
          {...(summary !== undefined && { summary })}
        />
      )}
=======
      <div className="mt-5 w-full max-w-[560px] overflow-hidden rounded-lg border border-rule bg-card text-left">
        <div className="flex items-start justify-between gap-2 px-3.5 py-2.5">
          <code className="min-w-0 flex-1 font-mono text-footnote/5 wrap-break-word text-bad">
            {summary}
          </code>
          <button
            aria-label={copyLabel}
            className="bj-press hit-44 relative flex size-7 shrink-0 items-center justify-center rounded-md border-0 bg-transparent text-muted hover:bg-wash hover:text-ink"
            onClick={async () => {
              await handleCopy();
            }}
            title={copyLabel}
            type="button"
          >
            {isCopied ? <Check size={14} /> : <Copy size={14} />}
          </button>
        </div>
        <div
          className={copyStatus === "failed" ? "px-3.5 pb-2.5 text-footnote text-bad" : "sr-only"}
          role="status"
        >
          {copyStatus === null ? "" : COPY_STATUS_TEXT[copyStatus]}
        </div>
        {detail !== undefined && detail.length > 0 && <ErrorDetailFold detail={detail} />}
      </div>
>>>>>>> origin/bj/S1-07-editor
      {actions !== undefined && <div className="mt-6 flex items-center gap-2.5">{actions}</div>}
    </div>
  );
};
