import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { type ContestRef, isProviderError } from "@better-judge/contract";
import { type ContestApp, contestQueryKeys, useContestApp } from "@better-judge/ui";

import type { CoursePages } from "./create-judge-app.ts";

const CHECK_EVERY_MS = 60_000;

const retryInterval = (error: unknown): number =>
  isProviderError(error)
    ? Math.max(CHECK_EVERY_MS, (error.retryAt ?? 0) - Date.now(), error.retryAfterMs ?? 0)
    : CHECK_EVERY_MS;

/**
The adapter keeps the page of a group for an hour, but asks for it again only when a query runs. The
header never leaves the screen, so without this a tab open for days shows the old deadline and results.
*/
export const hasRefreshedGroup = async (
  app: Pick<ContestApp, "getSession" | "queryClient">,
  course: Pick<CoursePages, "refreshGroup">,
  ref: ContestRef,
): Promise<boolean> => {
  const session = app.getSession(ref);
  if (session === undefined || !(await course.refreshGroup(ref.instance, session.user))) {
    return false;
  }
  const { user } = session;
  const keys = [
    contestQueryKeys.deadlines(ref, user.id),
    contestQueryKeys.variant(ref, user.id),
    contestQueryKeys.standingsAvailability(ref, user.id),
    contestQueryKeys.standings(ref, user.id),
  ];
  await Promise.all(
    keys.map(async (queryKey) => {
      await app.queryClient.invalidateQueries({ queryKey });
    }),
  );
  return true;
};

const useFreshGroup = (course: CoursePages, contestId: string | undefined): unknown => {
  const [failure, setFailure] = useState<{ contestId: string; error: unknown }>();
  const app = useContestApp();
  useEffect(() => {
    if (contestId === undefined) {
      return;
    }
    const refresh = async (): Promise<void> => {
      try {
        const isUpdated = await hasRefreshedGroup(app, course, {
          instance: app.instance,
          contestId,
        });
        if (isUpdated) {
          setFailure(undefined);
        }
      } catch (error) {
        setFailure({ contestId, error });
      }
    };
    const check = (): void => {
      if (!document.hidden) {
        void refresh();
      }
    };
    const timer = setInterval(check, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [app, contestId, course]);
  return failure?.contestId === contestId ? failure?.error : undefined;
};

/** Follows the course pages of the open contest and gives its course name. */
export const useCourse = (
  course: CoursePages,
  contestId: string | undefined,
): { readonly title: string | undefined; readonly failure: unknown } => {
  const { instance } = useContestApp();
  const failure = useFreshGroup(course, contestId);
  const { data, error } = useQuery({
    queryKey: ["course-title", instance.origin, contestId],
    enabled: contestId !== undefined,
    staleTime: Infinity,
    queryFn: async ({ signal }) =>
      contestId === undefined ? null : await course.loadTitle(contestId, signal),
    // After `queryFn`: TypeScript takes the type of the data from the first callback it meets.
    refetchInterval: (query) =>
      query.state.status === "error" ? retryInterval(query.state.error) : false,
  });
  return { title: data ?? undefined, failure: failure ?? error ?? undefined };
};
