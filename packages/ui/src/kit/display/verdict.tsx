import type { CSSProperties, JSX, ReactNode } from "react";

import type { Verdict } from "@better-judge/contract";

export type VerdictMeta = {
  readonly code: string;
  readonly ru: string;
  readonly en: string;
};

type KnownVerdictKind = Exclude<Verdict["kind"], "unknown">;

const KNOWN_VERDICTS: Readonly<Record<KnownVerdictKind, Omit<VerdictMeta, "code">>> = {
  OK: { ru: "Полное решение", en: "OK" },
  AC: { ru: "Принято на проверку", en: "Accepted for testing" },
  WA: { ru: "Неправильный ответ", en: "Wrong answer" },
  CE: { ru: "Ошибка компиляции", en: "Compilation error" },
  TL: { ru: "Превышено время", en: "Time-limit exceeded" },
  WT: { ru: "Превышено реальное время", en: "Wall time-limit exceeded" },
  ML: { ru: "Превышена память", en: "Memory limit exceeded" },
  RT: { ru: "Ошибка выполнения", en: "Runtime error" },
  PE: { ru: "Неправильный формат вывода", en: "Presentation error" },
  PT: { ru: "Частичное решение", en: "Partial solution" },
  RJ: { ru: "Отклонено", en: "Rejected" },
  DQ: { ru: "Дисквалифицировано", en: "Disqualified" },
  SV: { ru: "Нарушение безопасности", en: "Security violation" },
  ST: { ru: "Нарушение стиля", en: "Coding style violation" },
  CF: { ru: "Ошибка проверки", en: "Check failed" },
  SY: { ru: "Ошибка синхронизации", en: "Synchronization error" },
  IG: { ru: "Игнорировано", en: "Ignored" },
  SK: { ru: "Пропущено", en: "Skipped" },
  SM: { ru: "На собеседование", en: "Summoned" },
  PR: { ru: "Ожидает проверки", en: "Pending review" },
  PENDING: { ru: "Ожидает решения", en: "Pending" },
  Q: { ru: "В очереди", en: "In queue" },
  COMPILING: { ru: "Компилируется", en: "Compiling" },
  COMPILED: { ru: "Скомпилировано", en: "Compiled" },
  RUN: { ru: "Тестируется", en: "Running" },
};

export const verdictInfo = (verdict: Verdict): VerdictMeta => {
  if (verdict.kind === "unknown") {
    const code = `#${verdict.code}`;
    return { code, ru: `Вердикт ${code}`, en: code };
  }
  const entry = KNOWN_VERDICTS[verdict.kind];
  return { code: verdict.kind, ru: entry.ru, en: entry.en };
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
  props: Pick<VerdictChipProps, "children" | "title" | "tone" | "verdict">,
) => {
  const meta = props.verdict === undefined ? undefined : verdictInfo(props.verdict);
  return {
    dataTone: props.tone ?? props.verdict?.kind ?? "none",
    resolvedTitle: props.title ?? meta?.ru,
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
  const { content, dataTone, resolvedTitle } = resolveChipData({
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
