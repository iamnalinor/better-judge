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
  /** The group page, or `null` when there is none for any reason. Decorations fall back to the judge's data. */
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

export function loadSessionGroup(lookup: GroupLookup): SessionGroup {
  type PendingGroup = {
    readonly controller: AbortController;
    readonly result: Promise<GroupResult>;
    readers: number;
  };
  let settled: undefined | { readonly result: GroupResult; readonly expiresAt: number };
  let pending: PendingGroup | undefined;

  const settle = async (signal: AbortSignal) => {
    const result = await resolveGroup(lookup, signal);
    signal.throwIfAborted();
    if (canKeep(result)) {
      settled = { result, expiresAt: Date.now() + GROUP_PAGE_TTL_MS };
    }
    return result;
  };

  const read = async (signal?: AbortSignal): Promise<GroupResult> => {
    signal?.throwIfAborted();
    if (settled !== undefined && Date.now() < settled.expiresAt) {
      return settled.result;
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
    isExpired: () => settled !== undefined && Date.now() >= settled.expiresAt,
    load: async (signal) => {
      const result = await read(signal);
      return result.kind === "found" ? result.page : null;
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
