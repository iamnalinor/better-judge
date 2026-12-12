import {
  type JSX,
  type ReactNode,
  type Ref,
  type RefObject,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { Check } from "../../../kit/primitives/icons.tsx";
import { CopyIcon } from "../copy-icon.tsx";
import { diffLines, type DiffOp, diffStat, type DiffStats } from "./diff.ts";

export type RunCodeHandle = {
  readonly highlight: (line: number) => void;
  readonly reveal: (line: number) => void;
  readonly clear: () => void;
};

export type RunCodeAgainst = {
  readonly code: string;
  readonly label: string;
  readonly older: boolean;
};

export type RunCodeProps = {
  readonly code: string;
  readonly against?: RunCodeAgainst;
  readonly size: "page" | "panel";
  readonly footer?: ReactNode;
  readonly scrollPanel?: RefObject<HTMLDivElement | null>;
  readonly ref?: Ref<RunCodeHandle>;
};

const DIFF_ROW_STYLE: Readonly<
  Record<DiffOp["kind"], { readonly bg: string; readonly prefix: string; readonly tone: string }>
> = {
  add: { bg: "bg-ok-bg", prefix: "+", tone: "text-ok" },
  del: { bg: "bg-bad-bg", prefix: "−", tone: "text-bad" },
  same: { bg: "", prefix: " ", tone: "text-faint" },
};

const scrollRowIntoView = (
  container: HTMLDivElement | null,
  panel: HTMLDivElement | null | undefined,
  lineNo: number,
): void => {
  const row = container?.querySelector(`[data-line="${CSS.escape(String(lineNo))}"]`);
  if (row === null || row === undefined) {
    return;
  }
  if (panel === null || panel === undefined) {
    row.scrollIntoView({ block: "nearest", inline: "nearest" });
    return;
  }
  const top = panel.getBoundingClientRect().top + panel.clientTop;
  const bottom = top + panel.clientHeight;
  const bounds = row.getBoundingClientRect();
  if (bounds.top < top) {
    panel.scrollBy({ top: bounds.top - top });
  } else if (bounds.bottom > bottom) {
    panel.scrollBy({ top: bounds.bottom - bottom });
  }
};

const CodeBody = ({
  code,
  fontClass,
  highlightLine,
}: {
  readonly code: string;
  readonly fontClass: string;
  readonly highlightLine?: number;
}): JSX.Element => {
  const lines = code.split("\n");
  return (
    <div className={`font-mono ${fontClass}`}>
      {lines.map((line, idx) => {
        const lineNo = idx + 1;
        return (
          <div
            className={`flex px-3.5 whitespace-pre ${highlightLine === lineNo ? "bg-bad-bg" : ""}`}
            data-line={lineNo}
            // eslint-disable-next-line @eslint-react/no-array-index-key -- fixed lines of one code snapshot
            key={idx}
          >
            <span className="mr-4 inline-block w-8 flex-none text-right text-faint select-none">
              {lineNo}
            </span>
            <span className="text-ink">{line.length > 0 ? line : " "}</span>
          </div>
        );
      })}
    </div>
  );
};

const DiffBody = ({
  fontClass,
  ops,
}: {
  readonly ops: readonly DiffOp[];
  readonly fontClass: string;
}): JSX.Element => {
  return (
    <div className={`font-mono ${fontClass}`}>
      {ops.map((op, idx) => {
        const style = DIFF_ROW_STYLE[op.kind];
        return (
          <div
            className={`flex px-3.5 whitespace-pre ${style.bg}`}
            // eslint-disable-next-line @eslint-react/no-array-index-key -- fixed diff rows for one snapshot
            key={idx}
          >
            <span className="mr-2 inline-block w-7 flex-none text-right text-faint select-none">
              {op.oldNo ?? ""}
            </span>
            <span className="mr-2 inline-block w-7 flex-none text-right text-faint select-none">
              {op.newNo ?? ""}
            </span>
            <span className={`mr-2 inline-block w-3 flex-none select-none ${style.tone}`}>
              {style.prefix}
            </span>
            <span className="text-ink">{op.line.length > 0 ? op.line : " "}</span>
          </div>
        );
      })}
    </div>
  );
};

const DiffToggle = ({
  isShowingDiff,
  label,
  onToggle,
  stats,
}: {
  readonly isShowingDiff: boolean;
  readonly label: string;
  readonly stats: DiffStats;
  readonly onToggle: (isChecked: boolean) => void;
}): JSX.Element => (
  <label
    className={`bj-press flex h-8 cursor-pointer items-center gap-2 rounded-md border pr-2.5 pl-2 text-footnote text-ink select-none ${isShowingDiff ? "border-rule2 bg-wash" : "border-rule bg-card not-disabled:hover:bg-wash"}`}
  >
    <input
      checked={isShowingDiff}
      className="peer sr-only"
      onChange={(event) => {
        onToggle(event.target.checked);
      }}
      type="checkbox"
    />
    <span
      aria-hidden="true"
      className={`flex size-4 flex-none items-center justify-center rounded-sm border peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-def ${isShowingDiff ? "border-ink bg-ink text-paper" : "border-rule2 bg-card text-transparent"}`}
    >
      <Check size={11} />
    </span>
    Дифф с {label}
    <span className="flex gap-1.5">
      <span className="text-ok">+{stats.add}</span>
      <span className="text-bad">−{stats.del}</span>
    </span>
  </label>
);

const resolveDiffPair = (
  code: string,
  against: RunCodeAgainst | undefined,
): { readonly hasDiff: boolean; readonly prevCode: string; readonly curCode: string } => {
  if (against === undefined || against.code === code) {
    return { hasDiff: false, prevCode: code, curCode: code };
  }
  return against.older
    ? { hasDiff: true, prevCode: against.code, curCode: code }
    : { hasDiff: true, prevCode: code, curCode: against.code };
};

const RunCodeHeader = ({
  againstLabel,
  code,
  isPage,
  isShowingDiff,
  onToggle,
  stats,
}: {
  readonly code: string;
  readonly isPage: boolean;
  readonly againstLabel?: string;
  readonly isShowingDiff: boolean;
  readonly stats: DiffStats | null;
  readonly onToggle: (isChecked: boolean) => void;
}): JSX.Element => (
  <div className="flex min-h-8 items-center gap-1">
    <h2
      className={
        isPage ? "m-0 text-body font-semibold" : "m-0 text-footnote font-semibold text-muted"
      }
    >
      Код
    </h2>
    <CopyIcon text={code} />
    <span className="flex-1" />
    {againstLabel !== undefined && stats !== null && (
      <DiffToggle
        isShowingDiff={isShowingDiff}
        label={againstLabel}
        onToggle={onToggle}
        stats={stats}
      />
    )}
  </div>
);

/** Displays submission source code with copy action, CE line highlight, and optional diff toggle. */
export const RunCode = ({
  against,
  code,
  footer,
  ref,
  scrollPanel,
  size,
}: RunCodeProps): JSX.Element => {
  const [isDiffEnabled, setIsDiffEnabled] = useState(false);
  const [focusLine, setFocusLine] = useState<null | {
    readonly no: number;
    readonly reveal: boolean;
  }>(null);
  const codeRef = useRef<HTMLDivElement>(null);
  const isPage = size === "page";
  const { curCode, hasDiff, prevCode } = resolveDiffPair(code, against);
  const isShowingDiff = isDiffEnabled && hasDiff;
  const ops = useMemo(
    () => (hasDiff ? diffLines(prevCode, curCode) : []),
    [curCode, hasDiff, prevCode],
  );
  const stats = hasDiff ? diffStat(ops) : null;
  const fontClass = isPage ? "text-[14px] leading-[22px]" : "text-caption leading-[19px]";

  useImperativeHandle(
    ref,
    () => ({
      highlight: (no) => {
        setFocusLine({ no, reveal: false });
      },
      reveal: (no) => {
        setIsDiffEnabled(false);
        setFocusLine({ no, reveal: true });
      },
      clear: () => {
        setFocusLine(null);
      },
    }),
    [],
  );

  useLayoutEffect(() => {
    if (focusLine?.reveal === true) {
      scrollRowIntoView(codeRef.current, scrollPanel?.current, focusLine.no);
    }
  }, [focusLine, scrollPanel]);

  return (
    <section className="flex flex-col gap-2">
      <RunCodeHeader
        code={code}
        isPage={isPage}
        isShowingDiff={isShowingDiff}
        onToggle={setIsDiffEnabled}
        stats={stats}
        {...(against !== undefined && hasDiff && { againstLabel: against.label })}
      />
      <div
        aria-label="Код посылки"
        className={`overflow-x-auto rounded-md border border-rule bg-card ${isPage ? "py-3" : "py-2.5"}`}
        data-run-scroll=""
        ref={codeRef}
        role="region"
        tabIndex={0}
      >
        <div className="w-max min-w-full">
          {isShowingDiff ? (
            <DiffBody fontClass={fontClass} ops={ops} />
          ) : (
            <CodeBody
              code={code}
              fontClass={fontClass}
              {...(focusLine !== null && { highlightLine: focusLine.no })}
            />
          )}
        </div>
      </div>
      {footer}
    </section>
  );
};
