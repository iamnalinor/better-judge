import type { CatalogContext, ContestCatalogFeature, ContestSummary } from "@better-judge/contract";

import type { AdapterLogger } from "./load-session-group.ts";
import type { DescribeError } from "./page-diagnostic.ts";

import { hsePageErrorKind, hsePageFailure, readPage, unrecognizedPage } from "./page-request.ts";
import { type HseContest, parseStreamPage } from "./parse-stream-page.ts";

function summaries(
  contests: readonly HseContest[],
  instance: CatalogContext["instance"],
): readonly ContestSummary[] {
  return contests.map(({ contestId, title }) => ({ ref: { instance, contestId }, title }));
}

export type Reporting = { readonly describeError: DescribeError; readonly logger: AdapterLogger };

export function streamCatalog(
  context: CatalogContext,
  { describeError, logger }: Reporting,
): ContestCatalogFeature {
  const request = {
    cause: "HSE catalog request failed",
    operation: "hse-catalog",
    url: new URL("/hse/", context.instance.origin).href,
  };
  const loadPage = async (signal?: AbortSignal) => {
    try {
      return await readPage(context, "/hse/", signal);
    } catch (error) {
      signal?.throwIfAborted();
      throw hsePageFailure({ kind: hsePageErrorKind(error), retryable: false }, request, {
        describeError,
        error,
      });
    }
  };
  return {
    load: async (signal) => {
      try {
        const page = await loadPage(signal);
        const contests = parseStreamPage(page.document, page.url);
        if (contests.length === 0) {
          // A stub such as "Service unavailable" also comes with HTTP 200. An empty list would hide
          // every contest of the account without a reason.
          throw unrecognizedPage(request);
        }
        return summaries(contests, context.instance);
      } catch (error) {
        signal?.throwIfAborted();
        logger.warn("Unable to load the HSE stream catalog.");
        throw error;
      }
    },
  };
}
