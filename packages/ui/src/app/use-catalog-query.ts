import { useQuery, type UseQueryResult } from "@tanstack/react-query";

import type { ContestSummary } from "@better-judge/contract";

import { useAccountUser, useContestApp } from "./contest-app-provider.tsx";
import { contestQueryKeys } from "./query-keys.ts";

export type CatalogQueryResult =
  | { readonly available: false }
  | { readonly available: true; readonly contests: readonly ContestSummary[] };

/** Queries the provider's contest catalog once per instance and distinguishes unavailable from empty. */
export const useCatalogQuery = (isEnabled = true): UseQueryResult<CatalogQueryResult> => {
  const app = useContestApp();
  const user = useAccountUser();
  const key = contestQueryKeys.catalog(app.instance);
  return useQuery<CatalogQueryResult>({
    queryKey: user === undefined ? key : [...key, user.id],
    enabled: isEnabled && (user !== undefined || app.provider.catalog !== undefined),
    queryFn: async ({ signal }) => {
      if (user !== undefined && app.account !== undefined) {
        return { available: true, contests: await app.account.catalog(signal) };
      }
      const feature = await app.provider.catalog?.(app.instance, signal);
      return feature === undefined
        ? { available: false }
        : { available: true, contests: await feature.load(signal) };
    },
  });
};
