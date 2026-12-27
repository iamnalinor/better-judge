import type { ReactNode } from "react";

import { Empty, useContestApp, useContestStatusQuery } from "@better-judge/ui";

/** Replaces the contest screens with a notice until the contest starts. */
export const ContestGate = ({
  children,
  contestId,
}: {
  readonly children: ReactNode;
  readonly contestId: string;
}) => {
  const { instance } = useContestApp();
  const status = useContestStatusQuery({ instance, contestId }).data;
  // Some judges omit the started flag and withhold the problem list until the scheduled start.
  const isScheduled =
    status?.phase === undefined &&
    status?.startsAt !== undefined &&
    status.serverTime !== undefined &&
    status.startsAt > status.serverTime;
  if (isScheduled || status?.phase === "notStarted") {
    return (
      <main>
        <Empty title="Контест не начался" />
      </main>
    );
  }
  return <>{children}</>;
};
