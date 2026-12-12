import type { JSX } from "react";

import { summarizeProgress } from "../screens/parts/contest-progress.ts";
import { plural } from "../screens/parts/format.ts";
import { useContestStatusQuery, useRunsQuery } from "../screens/parts/session-queries.ts";
import { useContestRoute } from "../screens/parts/use-contest-route.ts";

export const ContestProgressBadge = ({
  contestId,
}: {
  readonly contestId: string;
}): JSX.Element | null => {
  const { contestRef } = useContestRoute(contestId);
  const status = useContestStatusQuery(contestRef).data;
  const runs = useRunsQuery(contestRef).data;
  if (status === undefined || runs === undefined || status.problems.length === 0) {
    return null;
  }

  const total = status.problems.length;
  const { solved } = summarizeProgress(runs, status.problems);
  const accepted = status.problems.filter((problem) => solved.has(problem.id)).length;
  return (
    <span
      className="hidden flex-none pl-2 text-footnote whitespace-nowrap text-muted xl:inline"
      title={
        accepted === 0 && runs.length === 0
          ? "Посылок нет"
          : `Принято задач: ${accepted} из ${total}`
      }
    >
      {`${accepted} из ${total} ${plural(total, ["задачи", "задач", "задач"])}`}
    </span>
  );
};
