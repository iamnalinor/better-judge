import { type JSX, type RefObject, useEffect, useMemo, useRef, useState } from "react";

import { useMessages } from "../../../i18n/messages.ts";
import { type DiffRow, type DiffRowKind, withoutFinalNewline } from "../../../local-run/diff.ts";
import { tokenize } from "./highlight.ts";

const DIFF_ROW_CLASS: Readonly<Record<DiffRowKind, string>> = {
  add: "bj-diff-add",
  del: "bj-diff-del",
  same: "",
};

const CODE_CHUNK = 250;
const MAX_TOKENIZE_LEN = 2000;

/** Huge files render in chunks so opening a run never lags. */
const useChunkedCount = (total: number, minShown = 0) => {
  const [chunk, setChunk] = useState({ total, count: Math.min(total, CODE_CHUNK) });
  if (chunk.total !== total) {
    setChunk({ total, count: Math.min(total, CODE_CHUNK) });
  }
  const count = chunk.total === total ? chunk.count : Math.min(total, CODE_CHUNK);
  const shown = Math.max(count, Math.min(total, minShown));
  const sentinelRef = useRef<HTMLDivElement>(null);
  const setShown = (next: number): void => {
    setChunk({ total, count: next });
  };

  useEffect(() => {
    if (shown >= total) {
      return;
    }
    const el = sentinelRef.current;
    if (el === null || typeof IntersectionObserver === "undefined") {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setChunk((current) => ({
            total,
            count: Math.min(total, Math.max(current.count, shown) + CODE_CHUNK),
          }));
        }
      },
      { rootMargin: "400px 0px" },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [shown, total]);

  return { shown, setShown, sentinelRef };
};

const ChunkFooter = ({
  onShowAll,
  onShowMore,
  shown,
  sentinelRef,
  total,
}: {
  readonly shown: number;
  readonly total: number;
  readonly sentinelRef: RefObject<HTMLDivElement | null>;
  readonly onShowMore: () => void;
  readonly onShowAll: () => void;
}): JSX.Element => {
  const m = useMessages();
  return (
    <div
      className="mt-2 flex items-center gap-3 px-4 pt-2 font-sans text-caption text-muted"
      ref={sentinelRef}
    >
      <span>
        {m.showing} {shown} {m.of} {total} {m.lines}
      </span>
      <button
        className="bj-press rounded-md border border-rule bg-card px-2.5 py-1 text-caption font-semibold text-ink not-disabled:hover:bg-wash"
        onClick={onShowMore}
        type="button"
      >
        {m.showMore}
      </button>
      <button
        className="border-0 bg-transparent p-0 text-caption text-def hover:text-ink"
        onClick={onShowAll}
        type="button"
      >
        {m.showAll}
      </button>
    </div>
  );
};

export const CodeBody = ({
  code,
  fontSize,
  highlightLine,
}: {
  readonly code: string;
  readonly fontSize: number;
  readonly highlightLine?: number;
}): JSX.Element => {
  const lines = useMemo(() => withoutFinalNewline(code).split("\n"), [code]);
  const { sentinelRef, setShown, shown } = useChunkedCount(lines.length, highlightLine);
  const visible = shown < lines.length ? lines.slice(0, shown) : lines;
  return (
    <div style={{ fontFamily: "var(--mono)", fontSize, lineHeight: `${fontSize + 8}px` }}>
      {visible.map((line, idx) => {
        const lineNo = idx + 1;
        const isHighlighted = lineNo === highlightLine;
        return (
          <div
            className={`flex whitespace-pre ${isHighlighted ? "bj-ce-error-line" : ""}`}
            data-line={isHighlighted ? lineNo : undefined}
            // eslint-disable-next-line @eslint-react/no-array-index-key -- fixed lines of one code snapshot
            key={idx}
          >
            <span
              aria-hidden="true"
              className="w-[46px] flex-none pr-3.5 text-right text-faint select-none"
            >
              {lineNo}
            </span>
            <span className="pr-4">
              {line.length > MAX_TOKENIZE_LEN
                ? line
                : tokenize(line).map((token, tokenIdx) => (
                    // eslint-disable-next-line @eslint-react/no-array-index-key -- tokens of one line snapshot
                    <span className={token.className} key={tokenIdx}>
                      {token.text}
                    </span>
                  ))}
              {line === "" && " "}
            </span>
          </div>
        );
      })}
      {shown < lines.length && (
        <ChunkFooter
          onShowAll={() => {
            setShown(lines.length);
          }}
          onShowMore={() => {
            setShown(Math.min(lines.length, shown + CODE_CHUNK * 4));
          }}
          sentinelRef={sentinelRef}
          shown={shown}
          total={lines.length}
        />
      )}
    </div>
  );
};

export const DiffBody = ({
  fontSize,
  rows,
}: {
  readonly rows: readonly DiffRow[];
  readonly fontSize: number;
}): JSX.Element => {
  const { sentinelRef, setShown, shown } = useChunkedCount(rows.length);
  const visible = shown < rows.length ? rows.slice(0, shown) : rows;
  return (
    <div style={{ fontFamily: "var(--mono)", fontSize, lineHeight: `${fontSize + 8}px` }}>
      {visible.map((row, idx) => {
        let marker = " ";
        if (row.kind === "add") {
          marker = "+";
        } else if (row.kind === "del") {
          marker = "−";
        }
        return (
          <div
            className={`${DIFF_ROW_CLASS[row.kind]} flex whitespace-pre`}
            // eslint-disable-next-line @eslint-react/no-array-index-key -- fixed diff rows for one snapshot
            key={idx}
          >
            <span
              aria-hidden="true"
              className="w-10 flex-none pr-2.5 text-right text-faint select-none"
            >
              {row.prevLine ?? ""}
            </span>
            <span
              aria-hidden="true"
              className="w-10 flex-none pr-3.5 text-right text-faint select-none"
            >
              {row.curLine ?? ""}
            </span>
            <span
              className={`w-5 flex-none select-none ${row.kind === "add" ? "text-ok" : "text-bad"}`}
            >
              {marker}
            </span>
            <span className="pr-4">
              {row.segments.map((segment, segIdx) => (
                <span
                  className={segment.highlight ? "bj-diff-hl rounded-[3px]" : "rounded-[3px]"}
                  // eslint-disable-next-line @eslint-react/no-array-index-key -- segments of one row snapshot
                  key={segIdx}
                >
                  {segment.text}
                </span>
              ))}
              {row.segments.every((segment) => segment.text === "") && " "}
            </span>
          </div>
        );
      })}
      {shown < rows.length && (
        <ChunkFooter
          onShowAll={() => {
            setShown(rows.length);
          }}
          onShowMore={() => {
            setShown(Math.min(rows.length, shown + CODE_CHUNK * 4));
          }}
          sentinelRef={sentinelRef}
          shown={shown}
          total={rows.length}
        />
      )}
    </div>
  );
};
