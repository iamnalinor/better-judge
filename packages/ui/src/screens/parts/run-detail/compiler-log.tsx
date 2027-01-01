import { Fragment, type JSX, type ReactNode, type RefObject, useLayoutEffect, useRef } from "react";

import type { RunDetails } from "@better-judge/contract";

import type { RunCodeHandle } from "./run-code.tsx";

import { type Messages, useMessages } from "../../../i18n/messages.ts";

const FILE_LINE_RE = /(?:[\w./-]{1,120}\.(?:c|cc|cpp|cxx|h|hpp|py):|\bline )(\d+)/iu;
const TOKEN_RE =
  /(?:[\w./-]{1,120}\.(?:c|cc|cpp|cxx|h|hpp|py):|\bline )(\d+)|\berror:|\bwarning:/giu;
const ERROR_DIAGNOSTIC_RE = /:\s{0,20}(?:fatal )?error:/iu;

const lineNumber = (raw: string | undefined): null | number => {
  const num = raw === undefined ? 0 : Number(raw);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
};

/** Selects the first compiler error location, falling back to the first traceback or diagnostic. */
export const firstErrorLine = (log: string | undefined): null | number => {
  const lines = log?.split("\n") ?? [];
  const firstError = lines.find(
    (line) => ERROR_DIAGNOSTIC_RE.test(line) && FILE_LINE_RE.test(line),
  );
  return lineNumber(FILE_LINE_RE.exec(firstError ?? log ?? "")?.[1]);
};

type TokenRenderInput = {
  readonly token: string;
  readonly lineNo: null | number;
  readonly key: string;
  readonly onJumpLine?: (line: number) => void;
};

const renderToken = (
  m: Messages,
  { key, lineNo, onJumpLine, token }: TokenRenderInput,
): JSX.Element => {
  if (lineNo !== null && onJumpLine !== undefined) {
    return (
      <button
        className="cursor-pointer border-0 bg-transparent p-0 font-mono text-def underline decoration-def/50 underline-offset-2 hover:decoration-def"
        key={key}
        onClick={() => {
          onJumpLine(lineNo);
        }}
        title={m.showLine(lineNo)}
        type="button"
      >
        {token}
      </button>
    );
  }
  if (/^error:/i.test(token)) {
    return (
      <span className="font-semibold text-bad" key={key}>
        {token}
      </span>
    );
  }
  if (/^warning:/i.test(token)) {
    return (
      <span className="font-semibold text-warn" key={key}>
        {token}
      </span>
    );
  }
  return <Fragment key={key}>{token}</Fragment>;
};

const renderLogLine = (
  m: Messages,
  [line, lineIdx]: readonly [string, number],
  onJumpLine?: (line: number) => void,
): readonly ReactNode[] => {
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const match of line.matchAll(TOKEN_RE)) {
    const idx = match.index;
    if (idx > cursor) {
      parts.push(line.slice(cursor, idx));
    }
    const token = match[0];
    const lineNo = lineNumber(match[1]);
    parts.push(
      renderToken(m, {
        token,
        lineNo,
        key: `${lineIdx}-${idx}`,
        ...(onJumpLine !== undefined && { onJumpLine }),
      }),
    );
    cursor = idx + token.length;
  }
  if (cursor < line.length) {
    parts.push(line.slice(cursor));
  }
  return parts;
};

export type CompilerLogProps = {
  readonly log: string;
  readonly isPage: boolean;
  readonly onJumpLine?: (line: number) => void;
};

export const CompilerLog = ({ isPage, log, onJumpLine }: CompilerLogProps): JSX.Element => {
  const m = useMessages();
  const lines = log.split("\n");
  return (
    <pre
      aria-label={m.compilerOutput}
      className={`m-0 overflow-auto rounded-md border border-rule font-mono whitespace-pre-wrap ${isPage ? "bg-card px-3.5 py-3 text-[14px] leading-[22px]" : "bg-card px-3 py-2.5 text-caption leading-[19px] dark:bg-wash2"}`}
      data-run-scroll=""
      role="region"
      tabIndex={0}
    >
      {lines.map((line, lineIdx) => (
        // eslint-disable-next-line @eslint-react/no-array-index-key -- fixed lines of one compiler log snapshot
        <span key={lineIdx}>
          {renderLogLine(m, [line, lineIdx], onJumpLine)}
          {lineIdx < lines.length - 1 ? "\n" : ""}
        </span>
      ))}
    </pre>
  );
};

export const useHighlightedRunCode = (
  run: RunDetails | undefined,
): RefObject<null | RunCodeHandle> => {
  const runCodeRef = useRef<RunCodeHandle>(null);
  useLayoutEffect(() => {
    const line = run?.verdict.kind === "CE" ? firstErrorLine(run.compilerLog) : null;
    if (line === null) {
      runCodeRef.current?.clear();
    } else {
      runCodeRef.current?.highlight(line);
    }
  }, [run?.compilerLog, run?.id, run?.verdict.kind]);
  return runCodeRef;
};
