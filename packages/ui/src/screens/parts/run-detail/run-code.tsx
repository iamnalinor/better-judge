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

import { useMessages } from "../../../i18n/messages.ts";
import { CheckboxToggle } from "../../../kit/primitives/checkbox-toggle.tsx";
import { type DiffStat, diffStat, diffText } from "../../../local-run/diff.ts";
import { CopyIcon } from "../copy-icon.tsx";
import { CodeBody, DiffBody } from "./code-lines.tsx";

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
  readonly stats: DiffStat | null;
  readonly onToggle: (isChecked: boolean) => void;
}): JSX.Element => {
  const m = useMessages();
  return (
    <div className="flex min-h-8 items-center gap-1">
      <h2
        className={
          isPage ? "m-0 text-body font-semibold" : "m-0 text-footnote font-semibold text-muted"
        }
      >
        {m.code}
      </h2>
      <CopyIcon text={code} />
      <span className="flex-1" />
      {againstLabel !== undefined && stats !== null && (
        <CheckboxToggle checked={isShowingDiff} onToggle={onToggle}>
          {m.compare} {againstLabel}
          <span className="flex gap-1.5">
            <span className="text-ok">+{stats.added}</span>
            <span className="text-bad">−{stats.removed}</span>
          </span>
        </CheckboxToggle>
      )}
    </div>
  );
};

/** Displays submission source code with copy action, CE line highlight, and optional diff toggle. */
export const RunCode = ({
  against,
  code,
  footer,
  ref,
  scrollPanel,
  size,
}: RunCodeProps): JSX.Element => {
  const m = useMessages();
  const [isDiffEnabled, setIsDiffEnabled] = useState(false);
  const [focusLine, setFocusLine] = useState<null | {
    readonly no: number;
    readonly reveal: boolean;
  }>(null);
  const codeRef = useRef<HTMLDivElement>(null);
  const isPage = size === "page";
  const { curCode, hasDiff, prevCode } = resolveDiffPair(code, against);
  const isShowingDiff = isDiffEnabled && hasDiff;
  const rows = useMemo(
    () => (hasDiff ? diffText(prevCode, curCode) : []),
    [curCode, hasDiff, prevCode],
  );
  const stats = hasDiff ? diffStat(rows) : null;
  const fontSize = isPage ? 14 : 12;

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
        aria-label={m.submittedCode}
        className={`overflow-x-auto rounded-md border border-rule bg-card ${isPage ? "py-3" : "py-2.5"}`}
        data-run-scroll=""
        ref={codeRef}
        role="region"
        tabIndex={0}
      >
        <div className="w-max min-w-full">
          {isShowingDiff ? (
            <DiffBody fontSize={fontSize} rows={rows} />
          ) : (
            <CodeBody
              code={code}
              fontSize={fontSize}
              {...(focusLine !== null && { highlightLine: focusLine.no })}
            />
          )}
        </div>
      </div>
      {footer}
    </section>
  );
};
