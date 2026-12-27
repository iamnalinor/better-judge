import { createContext, useEffect, useSyncExternalStore } from "react";

import { contestQueryKeys, useActiveUser, useContestApp, useSessionUser } from "@better-judge/ui";

import type { CoursePages } from "./create-judge-app.ts";

export const CourseContext = createContext<CoursePages | null>(null);

const titleOf = (
  listing: ReturnType<NonNullable<CoursePages["stream"]>["snapshot"]> | undefined,
  contestId: string | undefined,
) => {
  const title = listing?.value?.find(({ ref }) => ref.contestId === contestId)?.title;
  return title === "" ? undefined : title;
};

const CHECK_EVERY_MS = 60_000;

/** The store publishes failures even if a different feature started the request. */
export const useCourse = (
  course: CoursePages,
  contestId: string | undefined,
): { readonly title: string | undefined; readonly failure: unknown } => {
  const { instance, queryClient } = useContestApp();
  const active = useActiveUser();
  const session = useSessionUser(contestId === undefined ? undefined : { instance, contestId });
  const user = contestId === undefined ? active : session;
  const { stream } = course;
  const listing = useSyncExternalStore(course.subscribe, () => stream?.snapshot());
  const group = useSyncExternalStore(course.subscribe, () =>
    user === undefined ? undefined : course.groupSnapshot(instance, user),
  );

  useEffect(() => {
    if (stream === undefined) {
      return;
    }
    const refresh = async (): Promise<void> => {
      if (user !== undefined) {
        try {
          await course.refreshGroup(instance, user);
        } catch {
          // The adapter publishes the failure to every subscriber.
        }
      }
    };
    const check = () => {
      if (document.hidden) {
        return;
      }
      if (contestId !== undefined) {
        void stream.read();
      } else if (user !== undefined && stream.isExpired()) {
        void queryClient.invalidateQueries({ queryKey: contestQueryKeys.catalog(instance) });
      }
      void refresh();
    };
    check();
    const timer = setInterval(check, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [course, contestId, instance, queryClient, stream, user]);

  return {
    title: titleOf(listing, contestId),
    failure:
      contestId === undefined && listing?.error !== undefined
        ? undefined
        : (group?.error ?? listing?.error),
  };
};
