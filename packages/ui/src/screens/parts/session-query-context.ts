import { useSyncExternalStore } from "react";

import type { ContestRef, ContestSession } from "@better-judge/contract";

import { useContestApp, useSession } from "../../app/contest-app-provider.tsx";

const noop = () => undefined;
const ignore = () => noop;

export const usePublicationVersion = (
  publication: ContestSession["publication"],
): number | undefined =>
  useSyncExternalStore(
    publication?.subscribe ?? ignore,
    () => publication?.snapshot()?.version,
    () => undefined,
  );

export const useSessionQueryContext = (
  ref: ContestRef | undefined,
  isPublished = false,
): {
  readonly app: ReturnType<typeof useContestApp>;
  readonly safeRef: ContestRef;
  readonly session: ContestSession | undefined;
  readonly revision: readonly (number | string)[];
  readonly tableRevision: readonly (number | string)[];
  readonly read: <T>(
    task: (session: ContestSession, signal?: AbortSignal) => Promise<T>,
    signal: AbortSignal,
  ) => Promise<T>;
} => {
  const app = useContestApp();
  const safeRef = ref ?? { instance: app.instance, contestId: "" };
  const session = useSession(isPublished ? safeRef : undefined);
  const publication = session?.publication;
  const revision = usePublicationVersion(publication);
  const published = publication?.snapshot()?.publishedVersion;
  const identity = session?.user;
  const suffix = (version = 0) =>
    publication === undefined ? [] : [identity?.login ?? "", identity?.displayName ?? "", version];
  const read = <T>(
    task: (session: ContestSession, signal?: AbortSignal) => Promise<T>,
    signal: AbortSignal,
  ): Promise<T> =>
    app.runWithSession(safeRef, task, {
      retryOnSessionExpired: true,
      signal,
      source: publication === undefined ? "judge" : "publication",
    });
  return {
    app,
    safeRef,
    read,
    session,
    revision: suffix(revision),
    tableRevision: suffix(published),
  };
};
