import type { ReactNode } from "react";

import { useLocation } from "react-router";

import {
  Empty,
  JuryNotices,
  parseContestPath,
  useContestApp,
  useContestStatusQuery,
  useMessages,
  useRouterAdapter,
} from "@better-judge/ui";

/** Replaces the contest screens with a notice until the contest starts. The jury can write before that. */
export const ContestGate = ({
  children,
  contestId,
}: {
  readonly children: ReactNode;
  readonly contestId: string;
}) => {
  const m = useMessages();
  const { instance } = useContestApp();
  const { basePath } = useRouterAdapter();
  const { pathname } = useLocation();
  const status = useContestStatusQuery({ instance, contestId }).data;
  // Some judges omit the started flag and withhold the problem list until the scheduled start.
  const isScheduled =
    status?.phase === undefined &&
    status?.startsAt !== undefined &&
    status.serverTime !== undefined &&
    status.startsAt > status.serverTime;
  const hasNotStarted = isScheduled || status?.phase === "notStarted";
  if (hasNotStarted && parseContestPath(pathname, basePath).kind !== "questions") {
    return (
      <main>
        <JuryNotices contestRef={{ instance, contestId }} />
        <Empty title={m.notStarted} />
      </main>
    );
  }
  return <>{children}</>;
};
