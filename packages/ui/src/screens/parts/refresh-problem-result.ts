import {
  type ContestRef,
  type ContestStatus,
  type RunDetails,
  type RunId,
  type RunSummary,
  withProblemResult,
} from "@better-judge/contract";

import type { ContestApp } from "../../app/create-contest-app.ts";

import { contestQueryKeys } from "../../app/query-keys.ts";
import { isPollableVerdict } from "./verdict-format.ts";

export const receiptKey = (
  ref: ContestRef,
  userId: string,
  id: RunId,
): readonly [...ReturnType<typeof contestQueryKeys.run>, "receipt"] =>
  [...contestQueryKeys.run(ref, userId, id), "receipt"] as const;

type Owner = { readonly ref: ContestRef; readonly userId: string };

const shouldRefresh = (app: ContestApp, { ref, userId }: Owner, run: RunDetails): boolean => {
  if (isPollableVerdict(run.verdict)) {
    return false;
  }
  const client = app.queryClient;
  const receipt = receiptKey(ref, userId, run.id);
  if (client.getQueryData(receipt) === true) {
    client.removeQueries({ queryKey: receipt, exact: true });
    return true;
  }
  // Opening a historical verdict is not a change to the problem.
  const previous = client.getQueryData<RunDetails>(contestQueryKeys.run(ref, userId, run.id));
  const runs = client.getQueryData<readonly RunSummary[]>(contestQueryKeys.runs(ref, userId));
  const known = previous ?? runs?.find((item) => item.id === run.id);
  return known !== undefined && isPollableVerdict(known.verdict);
};

// Run this once per shared query, not once per view observing the run. A receipt
// may already be final on the first read, before it appears in either list.
export const refreshProblemResult = async (
  app: ContestApp,
  owner: Owner,
  run: RunDetails,
): Promise<void> => {
  const { ref, userId } = owner;
  const client = app.queryClient;
  const statusKey = contestQueryKeys.status(ref, userId);
  if (
    !shouldRefresh(app, owner, run) ||
    client.getQueryData<ContestStatus>(statusKey)?.scoreSystem === undefined
  ) {
    return;
  }
  const queryKey = contestQueryKeys.problem(ref, userId, run.problemId);
  // A read started before the verdict could still contain the old score.
  await client.cancelQueries({ queryKey, exact: true });
  if (app.getSessionUser(ref)?.id !== userId) {
    return;
  }
  try {
    const result = await client.query({
      queryKey,
      staleTime: 0,
      queryFn: async ({ signal }) =>
        await app.runWithSession(
          ref,
          async (session, active) => await session.problem(run.problemId, active),
          { signal, retryOnSessionExpired: true },
        ),
    });
    client.setQueryData<ContestStatus>(statusKey, (status) =>
      status === undefined
        ? undefined
        : {
            ...status,
            problems: status.problems.map((item) =>
              item.id === result.id ? withProblemResult(item, result) : item,
            ),
          },
    );
  } catch {
    // The problem query reports its own error. The final run is still valid.
  }
};
