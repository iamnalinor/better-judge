import { use, useSyncExternalStore } from "react";

import { ContestsView } from "@better-judge/ui";

import { CourseContext } from "./course.ts";

export const ContestList = () => {
  const course = use(CourseContext);
  if (course === null) {
    throw new Error("Missing CourseContext");
  }
  const isFallback = useSyncExternalStore(
    course.subscribe,
    () => course.stream?.snapshot().error !== undefined,
  );
  return <ContestsView hideDeadlines={isFallback} />;
};
