import type { CSSProperties, JSX, ReactNode } from "react";

import type { Verdict } from "@better-judge/contract";

import { type Messages, ru, useMessages } from "../../i18n/messages.ts";

export type VerdictMeta = {
  readonly code: string;
  readonly label: string;
};

export const verdictInfo = (verdict: Verdict, m: Messages = ru): VerdictMeta => {
  if (verdict.kind === "unknown") {
    const code = `#${verdict.code}`;
    return { code, label: `${m.verdict} ${code}` };
  }
  return { code: verdict.kind, label: m[`verdict${verdict.kind}`] };
};

export const isAcceptedVerdict = (verdict: Verdict): boolean =>
  verdict.kind === "OK" || verdict.kind === "AC";

export const isTransitionalVerdict = (verdict: Verdict): boolean =>
  verdict.kind === "Q" ||
  verdict.kind === "COMPILING" ||
  verdict.kind === "COMPILED" ||
  verdict.kind === "RUN";

export const hasFailedTest = (verdict: Verdict): boolean =>
  verdict.kind === "WA" ||
  verdict.kind === "TL" ||
  verdict.kind === "WT" ||
  verdict.kind === "ML" ||
  verdict.kind === "RT" ||
  verdict.kind === "PE";

export type VerdictChipTone = "empty" | "none" | "partial" | "zero" | Verdict["kind"];

export type VerdictChipProps = {
  readonly verdict?: Verdict;
  readonly tone?: VerdictChipTone;
  readonly children?: ReactNode;
  readonly className?: string;
  readonly title?: string;
  readonly style?: CSSProperties;
};

const resolveChipData = (
  m: Messages,
  props: Pick<VerdictChipProps, "children" | "title" | "tone" | "verdict">,
) => {
  const meta = props.verdict === undefined ? undefined : verdictInfo(props.verdict, m);
  return {
    dataTone: props.tone ?? props.verdict?.kind ?? "none",
    resolvedTitle: props.title ?? meta?.label,
    content: props.children ?? meta?.code ?? "",
  };
};

export const VerdictChip = ({
  children,
  className = "",
  style,
  title,
  tone,
  verdict,
}: VerdictChipProps): JSX.Element => {
  const m = useMessages();
  const { content, dataTone, resolvedTitle } = resolveChipData(m, {
    children,
    ...(title !== undefined && { title }),
    ...(tone !== undefined && { tone }),
    ...(verdict !== undefined && { verdict }),
  });
  return (
    <span
      className={`vchip bj-vchip ${className}`.trim()}
      data-v={dataTone}
      style={style}
      title={resolvedTitle}
    >
      {content}
    </span>
  );
};

export type VerdictTextProps = {
  readonly verdict: Verdict;
  readonly variant?: "default" | "head" | "plain";
  readonly children: ReactNode;
  readonly className?: string;
  readonly title?: string;
};

const TEXT_VARIANT: Readonly<Record<NonNullable<VerdictTextProps["variant"]>, string>> = {
  default: "",
  plain: "plain bj-vtext-plain",
  head: "vhead bj-vtext-head",
};

export const VerdictText = ({
  children,
  className = "",
  title,
  variant = "default",
  verdict,
}: VerdictTextProps): JSX.Element => {
  const composed = ["vtext bj-vtext", TEXT_VARIANT[variant], className]
    .filter((part) => part.length > 0)
    .join(" ");
  return (
    <span className={composed} data-v={verdict.kind} title={title}>
      {children}
    </span>
  );
};
