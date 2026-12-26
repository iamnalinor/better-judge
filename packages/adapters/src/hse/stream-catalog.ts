import type { CatalogContext, ContestCatalogFeature, ContestSummary } from "@better-judge/contract";

import type { DescribeError } from "./page-diagnostic.ts";

import {
  type AdapterLogger,
  hsePageErrorKind,
  hsePageFailure,
  readPage,
} from "./load-session-group.ts";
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
  return {
    load: async (signal) => {
      try {
        const page = await readPage(context, "/hse/", signal);
        return summaries(parseStreamPage(page.document, page.url), context.instance);
      } catch (error) {
        signal?.throwIfAborted();
        const message = "Unable to load the HSE stream catalog.";
        logger.warn(message);
        const kind = hsePageErrorKind(error);
        throw hsePageFailure(
          { kind, retryable: false },
          {
            cause: "HSE catalog request failed",
            operation: "hse-catalog",
            url: new URL("/hse/", context.instance.origin).href,
          },
          { describeError, error },
        );
      }
    },
  };
}
