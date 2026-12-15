import type { JSX } from "react";

import { countAccepted } from "../screens/parts/contest-progress.ts";
import { plural } from "../screens/parts/format.ts";
import {
  useContestStatusQuery,
  useRunsQuery,
  useVariantQuery,
} from "../screens/parts/session-queries.ts";
import { useContestRoute } from "../screens/parts/use-contest-route.ts";
import { variantProblems } from "../screens/parts/variant-problems.ts";

export type ContestProgressBadgeProps = {
  readonly contestId?: string;
  readonly className?: string;
};

export const ContestProgressBadge = ({
  className = "",
  contestId,
}: ContestProgressBadgeProps): JSX.Element | null => {
  const { contestRef } = useContestRoute(contestId);
  const status = useContestStatusQuery(contestRef).data;
  const variant = useVariantQuery(contestRef);
  const runs = useRunsQuery(contestRef).data;
  const problems = variantProblems(status?.problems ?? [], variant.data);
  if (runs === undefined || problems.length === 0 || variant.isLoading) {
    return null;
  }

  const total = problems.length;
  const ids = new Set(problems.map(({ id }) => id));
  const visibleRuns = runs.filter((run) => ids.has(run.problemId));
  const accepted = countAccepted(visibleRuns, problems);
  return (
    <span
      className={`hidden flex-none pl-2 text-footnote whitespace-nowrap text-muted xl:inline ${className}`.trim()}
      title={
        accepted === 0 && visibleRuns.length === 0
          ? "Посылок нет"
          : `Принято задач: ${accepted} из ${total}`
      }
    >
      {`${accepted} из ${total} ${plural(total, ["задачи", "задач", "задач"])}`}
    </span>
  );
};
