import { type AdapterContext, isProviderError } from "@better-judge/contract";

import type { AdapterLogger, DescribeError, PageRequest } from "./page-diagnostic.ts";

import { type ConfirmedGroup, confirmGroup } from "./confirmed-homework.ts";
import {
  hsePageErrorKind,
  hsePageFailure,
  HsePageHttpError,
  isRetryablePageError,
  type Page,
  readPage,
  unrecognizedPage,
} from "./page-request.ts";
import { pageStore, type PageStore } from "./page-store.ts";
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

const readCandidatePage = async ({
  canIgnoreNotFound,
  context,
  describeError,
  group,
}: {
  readonly canIgnoreNotFound: boolean;
  readonly context: AdapterContext;
  readonly describeError: DescribeError;
  readonly group: string;
}): Promise<null | Page> => {
  const path = `/hse/${group}/`;
  try {
    return await readPage(context, path);
  } catch (error) {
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
  context,
  candidates,
  describeError,
  logger,
}: GroupLookup): Promise<GroupResult> {
  const lookup = async (): Promise<GroupResult> => {
    try {
      const loaded = await Promise.all(
        candidates.map(
          async (group) =>
            await readCandidatePage({
              canIgnoreNotFound: candidates.length > 1,
              context,
              describeError,
              group,
            }),
        ),
      );
      return selectConfirmedGroup(
        loaded.filter((page) => page !== null),
        context.user,
      );
    } catch (error) {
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

type GroupLookup = {
  readonly context: AdapterContext;
  readonly candidates: readonly string[];
  readonly describeError: DescribeError;
  readonly logger: AdapterLogger;
};

export type SessionGroup = PageStore<ConfirmedGroup | null> & {
  readonly refresh: () => Promise<boolean>;
  readonly loadPublished: (signal?: AbortSignal) => Promise<ConfirmedGroup | null | undefined>;
};

export function loadSessionGroup(lookup: GroupLookup, notify: () => void): SessionGroup {
  const store = pageStore<ConfirmedGroup | null>(async (previous) => {
    const result = await resolveGroup(lookup);
    if (result.kind === "failed") {
      throw result.error;
    }
    if (result.kind === "absent") {
      return { value: null };
    }
    const value = confirmGroup(result.url, result.page, previous);
    return {
      value,
      ...(value.partial && { incomplete: unrecognizedPage(groupRequest(result.url)) }),
    };
  }, notify);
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
    loadPublished: async (signal?: AbortSignal) => {
      const { error, value } = await store.read(signal);
      if (error !== undefined) {
        throw error;
      }
      return value;
    },
  };
}
