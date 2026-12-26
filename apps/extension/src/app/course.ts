import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";

import type { ContestRef } from "@better-judge/contract";

import { type ContestApp, contestQueryKeys, useContestApp } from "@better-judge/ui";

import type { CoursePages } from "./create-judge-app.ts";

const CHECK_EVERY_MS = 60_000;

/**
The adapter keeps the page of a group for an hour, but asks for it again only when a query runs. The
header never leaves the screen, so without this a tab open for days shows the old deadline and results.
*/
export const refreshGroup = async (
  app: Pick<ContestApp, "getSession" | "queryClient">,
  course: Pick<CoursePages, "isGroupExpired">,
  ref: ContestRef,
): Promise<void> => {
  const session = app.getSession(ref);
  if (session === undefined || !course.isGroupExpired(ref.instance, session.user)) {
    return;
  }
  const { standings, user } = session;
  try {
    // Reads the page first: if the course site is down, the known deadline stays on the screen.
    // Not through `runWithSession`, which would report that as a lost connection to the judge.
    await standings?.isAvailable?.();
  } catch {
    return;
  }
  if (course.isGroupExpired(ref.instance, user)) {
    return;
  }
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
};

const useFreshGroup = (course: CoursePages | undefined, contestId: string | undefined): void => {
  const app = useContestApp();
  useEffect(() => {
    if (course === undefined || contestId === undefined) {
      return;
    }
    const check = (): void => {
      if (!document.hidden) {
        void refreshGroup(app, course, { instance: app.instance, contestId });
      }
    };
    const timer = setInterval(check, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [app, contestId, course]);
};

/** Follows the course pages of the open contest and gives its course name. */
export const useCourse = (
  course: CoursePages | undefined,
  contestId: string | undefined,
): { readonly title: string | undefined } => {
  const { instance } = useContestApp();
  useFreshGroup(course, contestId);
  const { data } = useQuery({
    queryKey: ["course-title", instance.origin, contestId],
    enabled: course !== undefined && contestId !== undefined,
    staleTime: Infinity,
    queryFn: async ({ signal }) =>
      course === undefined || contestId === undefined
        ? null
        : await course.loadTitle(contestId, signal),
  });
  return { title: data ?? undefined };
};
