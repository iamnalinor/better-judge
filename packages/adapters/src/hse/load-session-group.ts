import { type AdapterContext, isProviderError } from "@better-judge/contract";

import type { AdapterLogger, DescribeError, PageRequest } from "./page-diagnostic.ts";

import { awaitWithSignal } from "./await-with-signal.ts";
import {
  hsePageErrorKind,
  hsePageFailure,
  HsePageHttpError,
  isRetryablePageError,
  type Page,
  readPage,
  unrecognizedPage,
} from "./page-request.ts";
import { type GroupPage, parseGroupPage } from "./parse-group-page.ts";

const GROUP_PAGE_TTL_MS = 60 * 60 * 1000;

type GroupResult =
  /** No candidate page lists this student once: there is nothing to show until the pages change. */
  | { readonly kind: "absent" }
  /** A page could not be loaded or read. The next load tries again. */
  | { readonly kind: "failed"; readonly error: unknown }
  | { readonly kind: "found"; readonly page: GroupPage };

const groupRequest = (url: string): PageRequest => ({
  cause: "HSE group page request failed",
  operation: "hse-group",
  url,
});

const readCandidatePage = async (
  {
    canIgnoreNotFound,
    context,
    describeError,
    group,
  }: {
    readonly canIgnoreNotFound: boolean;
    readonly context: AdapterContext;
    readonly describeError: DescribeError;
    readonly group: string;
  },
  signal: AbortSignal,
): Promise<null | Page> => {
  const path = `/hse/${group}/`;
  try {
    return await readPage(context, path, signal);
  } catch (error) {
    signal.throwIfAborted();
    if (canIgnoreNotFound && error instanceof HsePageHttpError && error.status === 404) {
      return null;
    }
    throw hsePageFailure(
      { kind: hsePageErrorKind(error), retryable: isRetryablePageError(error) },
      groupRequest(new URL(path, context.instance.origin).href),
      { describeError, error },
    );
  }
};

function selectConfirmedGroup(
  existing: readonly Page[],
  user: AdapterContext["user"],
): GroupResult {
  const pages: GroupPage[] = [];
  for (const { document, url } of existing) {
    const page = parseGroupPage(document, url, { user, canShowPartial: existing.length === 1 });
    if (page === null) {
      // An unreadable candidate leaves membership unresolved.
      return { kind: "failed", error: unrecognizedPage(groupRequest(url.href)) };
    }
    pages.push(page);
  }
  const [confirmed, another] = pages.filter(({ membership }) => membership === "unique");
  const isAmbiguous = pages.some(({ membership }) => membership === "ambiguous");
  return confirmed === undefined || another !== undefined || isAmbiguous
    ? { kind: "absent" }
    : { kind: "found", page: confirmed };
}

async function resolveGroup(
  { context, candidates, describeError, logger }: GroupLookup,
  signal: AbortSignal,
): Promise<GroupResult> {
  const lookup = async (): Promise<GroupResult> => {
    try {
      const loaded = await Promise.all(
        candidates.map(
          async (group) =>
            await readCandidatePage(
              { canIgnoreNotFound: candidates.length > 1, context, describeError, group },
              signal,
            ),
        ),
      );
      return selectConfirmedGroup(
        loaded.filter((page) => page !== null),
        context.user,
      );
    } catch (error) {
      signal.throwIfAborted();
      return { kind: "failed", error };
    }
  };
  const result = await lookup();
  if (result.kind === "absent") {
    logger.warn("Unable to resolve the HSE group.");
  } else if (result.kind === "failed") {
    // The message of a provider error is built for logs: a kind, a known code and the page address.
    const reason = isProviderError(result.error) ? result.error.message : "unexpected failure";
    logger.warn(`Unable to resolve the HSE group: ${reason}`);
  }
  return result;
}

export type SessionGroup = {
  readonly isExpired: () => boolean;
  /** Whether another feature should reread the group after a timer or a manual retry. */
  readonly refresh: () => Promise<boolean>;
  /** Decorations may use the last known page during an outage. */
  readonly load: (signal?: AbortSignal) => Promise<GroupPage | null>;
  /** The group page, or `null` only when no page lists the student. Rejects when a page is unavailable. */
  readonly loadPublished: (signal?: AbortSignal) => Promise<GroupPage | null>;
};

type GroupLookup = {
  readonly context: AdapterContext;
  readonly candidates: readonly string[];
  readonly describeError: DescribeError;
  readonly logger: AdapterLogger;
};

/** Completed homework is shown right away, but a later load has to pick up newly completed tabs. */
const canKeep = (result: GroupResult): boolean =>
  result.kind === "absent" || (result.kind === "found" && result.page.partial !== true);

const FIRST_RETRY_MS = 60_000;

const retryLimit = (error: unknown, now: number): number =>
  isProviderError(error) ? Math.max(error.retryAt ?? 0, now + (error.retryAfterMs ?? 0)) : 0;

/** Automatic retries back off. Explicit reads may retry sooner unless the server forbids it. */
const groupCache = () => {
  let previous: GroupResult | undefined;
  let failure: Extract<GroupResult, { kind: "failed" }> | undefined;
  let nextAttemptAt = Infinity;
  let retryAt = 0;
  let delay = FIRST_RETRY_MS;
  let isChanged = false;
  const remember = (result: GroupResult): void => {
    const now = Date.now();
    if (result.kind === "failed") {
      failure = result;
      retryAt = retryLimit(result.error, now);
      nextAttemptAt = Math.max(now + delay, retryAt);
      return;
    }
    isChanged ||= previous !== undefined || failure !== undefined;
    failure = undefined;
    previous = result;
    delay = FIRST_RETRY_MS;
    nextAttemptAt = now + (canKeep(result) ? GROUP_PAGE_TTL_MS : FIRST_RETRY_MS);
  };
  return {
    remember,
    isExpired: () => Date.now() >= nextAttemptAt,
    advanceRetry: () => {
      if (failure !== undefined) {
        delay = Math.min(delay * 2, GROUP_PAGE_TTL_MS);
      }
    },
    cached: () => {
      if (failure !== undefined) {
        return Date.now() < retryAt ? failure : undefined;
      }
      return previous !== undefined && canKeep(previous) && Date.now() < nextAttemptAt
        ? previous
        : undefined;
    },
    fallback: () => (previous?.kind === "found" ? previous.page : null),
    takeChange: () => {
      const isValue = isChanged;
      isChanged = false;
      return isValue;
    },
  };
};

type PendingGroup = {
  readonly controller: AbortController;
  readonly result: Promise<GroupResult>;
  readers: number;
};

export function loadSessionGroup(lookup: GroupLookup): SessionGroup {
  const cache = groupCache();
  let pending: PendingGroup | undefined;

  const settle = async (signal: AbortSignal) => {
    const result = await resolveGroup(lookup, signal);
    signal.throwIfAborted();
    cache.remember(result);
    return result;
  };

  const read = async (signal?: AbortSignal): Promise<GroupResult> => {
    signal?.throwIfAborted();
    const cached = cache.cached();
    if (cached !== undefined) {
      return cached;
    }

    if (pending === undefined) {
      const controller = new AbortController();
      pending = { controller, result: settle(controller.signal), readers: 0 };
    }

    const request = pending;
    request.readers += 1;
    try {
      return await (signal === undefined
        ? request.result
        : awaitWithSignal(request.result, signal));
    } finally {
      request.readers -= 1;
      // Concurrent feature queries share the load and can cancel independently.
      if (request.readers === 0) {
        pending = undefined;
        request.controller.abort();
      }
    }
  };
  return {
    isExpired: cache.isExpired,
    refresh: async () => {
      if (cache.isExpired()) {
        cache.advanceRetry();
        const result = await read();
        if (result.kind === "failed") {
          throw result.error;
        }
      }
      return cache.takeChange();
    },
    load: async (signal) => {
      const result = await read(signal);
      return result.kind === "found" ? result.page : cache.fallback();
    },
    loadPublished: async (signal) => {
      const result = await read(signal);
      if (result.kind === "failed") {
        throw result.error;
      }
      return result.kind === "found" ? result.page : null;
    },
  };
}
