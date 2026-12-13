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

type Owner = { readonly ref: ContestRef; readonly userId: string; readonly version: number };

export const receiptKey = (
  { ref, userId, version }: Owner,
  id: RunId,
): readonly [...ReturnType<typeof contestQueryKeys.run>, "receipt", number] =>
  [...contestQueryKeys.run(ref, userId, id), "receipt", version] as const;

const isCurrentOwner = (app: ContestApp, { ref, userId, version }: Owner): boolean =>
  app.getSessionUser(ref)?.id === userId && app.getSessionVersion(ref) === version;

const shouldRefresh = (
  app: ContestApp,
  { ref, userId, version }: Owner,
  run: RunSummary,
): boolean => {
  if (isPollableVerdict(run.verdict)) {
    return false;
  }
  const client = app.queryClient;
  const receipt = receiptKey({ ref, userId, version }, run.id);
  const pending = client.getQueryData<boolean>(receipt);
  if (pending === false) {
    return false;
  }
  // Opening a historical verdict is not a change to the problem.
  const previous = client.getQueryData<RunDetails>(contestQueryKeys.run(ref, userId, run.id));
  const known =
    previous ??
    client
      .getQueryData<readonly RunSummary[]>(contestQueryKeys.runs(ref, userId))
      ?.find((item) => item.id === run.id);
  const isFinalChange =
    pending === true || (known !== undefined && isPollableVerdict(known.verdict));
  // Both run lists and the details can return the final receipt concurrently.
  if (isFinalChange) {
    client.setQueryData(receipt, false);
  }
  return isFinalChange;
};

const refreshJudgedScore = async (
  app: ContestApp,
  owner: Owner,
  run: RunSummary,
): Promise<void> => {
  const { ref, userId } = owner;
  const client = app.queryClient;
  const statusKey = contestQueryKeys.status(ref, userId);
  if (client.getQueryData<ContestStatus>(statusKey)?.scoreSystem === undefined) {
    return;
  }
  const queryKey = contestQueryKeys.problem(ref, userId, run.problemId);
  // A read started before the verdict could still contain the old score.
  await client.cancelQueries({ queryKey, exact: true });
  if (!isCurrentOwner(app, owner)) {
    return;
  }
  try {
    const result = await client.query({
      queryKey,
      staleTime: 0,
      queryFn: async ({ signal }) => {
        const problem = await app.runWithSession(
          ref,
          async (session, active) => await session.problem(run.problemId, active),
          { signal, retryOnSessionExpired: true },
        );
        if (!signal.aborted && !isCurrentOwner(app, owner)) {
          await client.cancelQueries({ queryKey, exact: true });
        }
        return problem;
      },
    });
    if (!isCurrentOwner(app, owner)) {
      return;
    }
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

// Run once per shared query. Either a list or the details can first see the final receipt.
export const refreshProblemResult = async (
  app: ContestApp,
  owner: Owner,
  run: RunSummary,
): Promise<void> => {
  if (!isCurrentOwner(app, owner) || !shouldRefresh(app, owner, run)) {
    return;
  }
  void app.queryClient.invalidateQueries({
    queryKey: contestQueryKeys.catalogPreview(owner.ref, owner.userId),
    exact: true,
  });
  await refreshJudgedScore(app, owner, run);
};
