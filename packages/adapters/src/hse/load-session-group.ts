import { type AdapterContext, isProviderError } from "@better-judge/contract";

import type { AdapterLogger, DescribeError, PageRequest } from "./page-diagnostic.ts";

import { type ConfirmedGroup, confirmGroup } from "./confirmed-homework.ts";
import { deadlineCache, type DeadlineStorage } from "./deadline-storage.ts";
import {
  hsePageErrorKind,
  hsePageFailure,
  HsePageHttpError,
  isRetryablePageError,
  type Page,
  readPage,
  unrecognizedPage,
} from "./page-request.ts";
import { pageStore, type PageStore, serverLimit } from "./page-store.ts";
import { type GroupPage, parseGroupPage } from "./parse-group-page.ts";

type GroupResult =
  /** No candidate page lists this student once: there is nothing to show until the pages change. */
  | { readonly kind: "absent" }
  /** A page could not be loaded or read. */
  | { readonly kind: "failed"; readonly error: unknown }
  | { readonly kind: "found"; readonly page: GroupPage; readonly url: string };

const groupRequest = (url: string): PageRequest => ({
  cause: "HSE group page request failed",
  operation: "hse-group",
  url,
});

export type CandidateBackoff = Map<string, { readonly error: unknown; readonly retryAt: number }>;

const recordBackoff = (
  backoff: CandidateBackoff | undefined,
  url: string,
  failure: unknown,
): void => {
  const now = Date.now();
  const retryAt = serverLimit(failure, now);
  if (retryAt > now) {
    backoff?.set(url, { error: failure, retryAt });
  }
};

const readCandidatePage = async ({
  backoff,
  canIgnoreNotFound,
  context,
  describeError,
  group,
}: {
  readonly backoff?: CandidateBackoff;
  readonly canIgnoreNotFound: boolean;
  readonly context: AdapterContext;
  readonly describeError: DescribeError;
  readonly group: string;
}): Promise<null | Page> => {
  const path = `/hse/${group}/`;
  const url = new URL(path, context.instance.origin).href;
  const limited = backoff?.get(url);
  if (limited !== undefined && Date.now() < limited.retryAt) {
    throw limited.error;
  }
  try {
    const page = await readPage(context, path);
    backoff?.delete(url);
    return page;
  } catch (error) {
    if (canIgnoreNotFound && error instanceof HsePageHttpError && error.status === 404) {
      backoff?.delete(url);
      return null;
    }
    const failure = hsePageFailure(
      { kind: hsePageErrorKind(error), retryable: isRetryablePageError(error) },
      groupRequest(url),
      { describeError, error },
    );
    recordBackoff(backoff, url, failure);
    throw failure;
  }
};

function selectConfirmedGroup(
  existing: readonly Page[],
  user: AdapterContext["user"],
): GroupResult {
  const pages: (GroupPage & { url: string })[] = [];
  for (const { document, url } of existing) {
    const page = parseGroupPage(document, url, { user, canShowPartial: existing.length === 1 });
    if (page === null) {
      // An unreadable candidate leaves membership unresolved.
      return { kind: "failed", error: unrecognizedPage(groupRequest(url.href)) };
    }
    pages.push({ ...page, url: url.href });
  }
  const [confirmed, another] = pages.filter(({ membership }) => membership === "unique");
  const isAmbiguous = pages.some(({ membership }) => membership === "ambiguous");
  return confirmed === undefined || another !== undefined || isAmbiguous
    ? { kind: "absent" }
    : { kind: "found", page: confirmed, url: confirmed.url };
}

async function resolveGroup({
  backoff,
  context,
  candidates,
  describeError,
  logger,
}: GroupLookup): Promise<GroupResult> {
  const loaded = await Promise.allSettled(
    candidates.map(
      async (group) =>
        await readCandidatePage({
          ...(backoff !== undefined && { backoff }),
          canIgnoreNotFound: candidates.length > 1,
          context,
          describeError,
          group,
        }),
    ),
  );
  const now = Date.now();
  const [failure] = loaded
    .filter((item) => item.status === "rejected")
    .toSorted((a, b) => serverLimit(b.reason, now) - serverLimit(a.reason, now));
  const result: GroupResult =
    failure === undefined
      ? selectConfirmedGroup(
          loaded.flatMap((item) =>
            item.status === "fulfilled" && item.value !== null ? [item.value] : [],
          ),
          context.user,
        )
      : { kind: "failed", error: failure.reason as unknown };
  if (result.kind === "absent") {
    logger.warn("Unable to resolve the HSE group.");
  } else if (result.kind === "failed") {
    // The message of a provider error is built for logs: a kind, a known code and the page address.
    const reason = isProviderError(result.error) ? result.error.message : "unexpected failure";
    logger.warn(`Unable to resolve the HSE group: ${reason}`);
  }
  return result;
}

type GroupLookup = {
  readonly backoff?: CandidateBackoff;
  readonly context: AdapterContext;
  readonly candidates: readonly string[];
  readonly storage: DeadlineStorage | undefined;
  readonly describeError: DescribeError;
  readonly logger: AdapterLogger;
};

export type SessionGroup = PageStore<ConfirmedGroup | null> & {
  readonly refresh: () => Promise<boolean>;
};

export function loadSessionGroup(lookup: GroupLookup, notify: () => void): SessionGroup {
  const cache = deadlineCache(lookup.storage, lookup.context, lookup.candidates);
  const store = pageStore<ConfirmedGroup | null>(
    async (previous) => {
      const result = await resolveGroup(lookup);
      if (result.kind === "failed") {
        throw result.error;
      }
      if (result.kind === "absent") {
        cache.write(null);
        return { value: null };
      }
      const value = confirmGroup(result.url, result.page, previous);
      cache.write(value);
      return {
        value,
        ...(value.partial && { incomplete: unrecognizedPage(groupRequest(result.url)) }),
      };
    },
    notify,
    cache.read(),
  );
  return {
    ...store,
    refresh: async () => {
      if (!store.isExpired()) {
        return false;
      }
      const { error } = await store.read();
      if (error !== undefined) {
        throw error;
      }
      return true;
    },
  };
}
