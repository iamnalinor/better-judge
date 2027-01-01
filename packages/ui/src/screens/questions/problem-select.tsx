import type { JSX } from "react";

import {
  problemId as brandProblemId,
  type ProblemId,
  type ProblemSummary,
} from "@better-judge/contract";

import { useMessages } from "../../i18n/messages.ts";
import { ChevronDown } from "../../kit/primitives/icons.tsx";
import { formatProblemLabel } from "../parts/format.ts";

export const ProblemSelect = ({
  disabled,
  errorId,
  id,
  isMissing,
  onChange,
  problems,
  value,
}: {
  readonly disabled: boolean;
  readonly errorId?: string;
  readonly id: string;
  readonly isMissing: boolean;
  readonly onChange: (id: ProblemId | undefined) => void;
  readonly problems: readonly ProblemSummary[];
  readonly value: ProblemId | undefined;
}): JSX.Element => {
  const m = useMessages();
  const hasOption = value === undefined || problems.some((problem) => problem.id === value);
  return (
    <div className="relative">
      <select
        aria-describedby={isMissing ? errorId : undefined}
        aria-invalid={isMissing || undefined}
        className={`h-[46px] w-full appearance-none rounded-md border bg-card pr-10 pl-3.5 text-subhead text-ellipsis text-ink outline-offset-0 disabled:opacity-60 ${
          isMissing ? "border-bad" : "border-rule2"
        }`}
        disabled={disabled}
        id={id}
        onChange={(event) => {
          const next = event.target.value;
          onChange(next === "" ? undefined : brandProblemId(next));
        }}
        value={value ?? ""}
      >
        <option value="">{m.entireContest}</option>
        {!hasOption && (
          <option disabled value={value}>
            {isMissing ? m.chooseProblem : m.problemName(value)}
          </option>
        )}
        {problems.map((problem) => (
          <option key={problem.id} value={problem.id}>
            {formatProblemLabel(problem, problem.id)}
          </option>
        ))}
      </select>
      <ChevronDown
        className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-faint"
        size={16}
      />
    </div>
  );
};
