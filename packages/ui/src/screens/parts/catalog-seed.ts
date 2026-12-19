import type { ContestRef, DeadlineNote, RunSummary } from "@better-judge/contract";

import type { ContestApp } from "../../app/create-contest-app.ts";

import { contestQueryKeys } from "../../app/query-keys.ts";

/** What a catalog row read completely, unfiltered by the variant, in the screen's own shape. */
export type CatalogSeed = {
  /** The contest's logout epoch when the row started loading. */
  readonly logoutEpoch: number;
  /** When the row asked for its runs and deadlines; the row itself lands after its slowest read. */
  readonly readStartedAt: number;
  readonly runs: readonly RunSummary[] | undefined;
  readonly loadedDeadlines: readonly DeadlineNote[] | undefined;
};

type SeedOptions<T> = {
  readonly initialData?: () => T | undefined;
  readonly initialDataUpdatedAt?: () => number | undefined;
};

/** Matches the catalog's own freshness and the screen's runs. */
const SEED_FRESH_MS = 15_000;

const usableState = (app: ContestApp, ref: ContestRef, userId: string) => {
  const state = app.queryClient.getQueryState<CatalogSeed>(
    contestQueryKeys.catalogPreview(ref, userId),
  );
  const seed = state?.data;
  if (state === undefined || seed === undefined) {
    return null;
  }
  const updatedAt = Math.min(seed.readStartedAt, state.dataUpdatedAt);
  return state.isInvalidated ||
    seed.logoutEpoch !== app.getLogoutEpoch(ref) ||
    Date.now() - updatedAt >= SEED_FRESH_MS
    ? null
    : { seed, updatedAt };
};

/**
Starts a screen query from the catalog row of the same contest and user while the row is fresh,
keeping the row's read time, so the screen's own staleness rules decide the next read.
*/
export const catalogSeed = <T>(
  app: ContestApp,
  { ref, userId }: { readonly ref: ContestRef; readonly userId: string | undefined },
  pick: (seed: CatalogSeed) => T | undefined,
): SeedOptions<T> =>
  userId === undefined
    ? {}
    : {
        initialData: () => {
          const usable = usableState(app, ref, userId);
          return usable === null ? undefined : pick(usable.seed);
        },
        initialDataUpdatedAt: () => usableState(app, ref, userId)?.updatedAt,
      };
