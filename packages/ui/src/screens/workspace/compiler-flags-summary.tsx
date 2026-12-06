import type { JSX } from "react";

import type { AppliedCompileOptions } from "@better-judge/contract";

import { splitCompileFlags } from "./compiler-settings.ts";

export type CompilerFlagsSummaryProps = {
  readonly compileOptions?: AppliedCompileOptions | null;
};

/** Renders applied and skipped local compiler flags as compact plain text without box chrome. */
export const CompilerFlagsSummary = ({
  compileOptions,
}: CompilerFlagsSummaryProps): JSX.Element => {
  if (compileOptions === undefined || compileOptions === null) {
    return (
      <div className="text-caption text-muted">
        Профиль: <span className="text-ink">по умолчанию</span>
      </div>
    );
  }
  const { applied, skipped } = splitCompileFlags(compileOptions.text, compileOptions.unsupported);
  const sourceLabel = compileOptions.source === "published" ? "Из контеста" : "Вручную";

  return (
    <div className="flex flex-col gap-0.5 text-caption text-muted">
      <div className="flex flex-wrap items-baseline gap-x-1.5">
        <span>{sourceLabel}:</span>
        <span className="font-mono text-ink">
          {applied.length > 0 ? applied.join(" ") : "нет применённых флагов"}
        </span>
      </div>
      {skipped.length > 0 && (
        <div className="flex flex-wrap items-baseline gap-x-1.5">
          <span>Пропущены:</span>
          <span className="font-mono text-warn">{skipped.join(" ")}</span>
        </div>
      )}
    </div>
  );
};
