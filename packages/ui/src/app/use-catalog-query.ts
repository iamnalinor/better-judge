import { useQuery, type UseQueryResult } from "@tanstack/react-query";

import type { ContestSummary } from "@better-judge/contract";

import { useContestApp } from "./contest-app-provider.tsx";
import { contestQueryKeys } from "./query-keys.ts";

export type CatalogQueryResult =
  | { readonly available: false }
  | { readonly available: true; readonly contests: readonly ContestSummary[] };

/** Queries the provider's contest catalog once per instance and distinguishes unavailable from empty. */
export const useCatalogQuery = (): UseQueryResult<CatalogQueryResult> => {
  const app = useContestApp();
  const hasCatalogFn = app.provider.catalog !== undefined;
  return useQuery<CatalogQueryResult>({
    queryKey: contestQueryKeys.catalog(app.instance),
    enabled: hasCatalogFn,
    queryFn: async ({ signal }) => {
      if (app.provider.catalog === undefined) {
        return { available: false };
      }
      const feature = await app.provider.catalog(app.instance, signal);
      return feature === undefined
        ? { available: false }
        : { available: true, contests: await feature.load(signal) };
    },
  });
};
