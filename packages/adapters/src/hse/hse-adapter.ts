import type {
  AdapterContext,
  CatalogContext,
  ContestRef,
  ContestSession,
  ContestSummary,
  InstanceRef,
  SiteAdapter,
  UserIdentity,
} from "@better-judge/contract";

import { awaitWithSignal } from "./await-with-signal.ts";
import { displaySession } from "./display.ts";
import { groupCandidatesFromLogin } from "./group-from-login.ts";
import { decorateHomework } from "./homework-session.ts";
import { loadSessionGroup, type SessionGroup } from "./load-session-group.ts";
import {
  type AdapterLogger,
  type DescribeError,
  describeTransportError,
  type Reporting,
} from "./page-diagnostic.ts";
import { streamCatalog } from "./stream-catalog.ts";

export type HseAdapterOptions = {
  readonly describeError?: DescribeError;
  readonly logger?: AdapterLogger;
  readonly testOrigin?: string;
};

const defaultLogger: AdapterLogger = {
  warn: (message) => {
    // eslint-disable-next-line no-console -- Report a static fallback message when the host supplies no logger.
    console.warn(message);
  },
};

const hseOrigin = "https://contest.solutions";
/** Shares public course names across contest sessions, including deep links after F5. */
const createTitleCache = (reporting: Reporting) => {
  const streams = new Map<string, Promise<readonly ContestSummary[]>>();
  /** A failure leaves the cache even if every reader has gone, so the next one asks again. */
  const forgetFailure = async (
    key: string,
    entry: Promise<readonly ContestSummary[]>,
  ): Promise<void> => {
    try {
      await entry;
    } catch {
      if (streams.get(key) === entry) {
        streams.delete(key);
      }
    }
  };
  return {
    remember: ({ instance }: CatalogContext, contests: readonly ContestSummary[]) => {
      streams.set(instance.origin, Promise.resolve(contests));
    },
    load: async (context: CatalogContext, signal?: AbortSignal) => {
      signal?.throwIfAborted();
      const key = context.instance.origin;
      let pending = streams.get(key);
      if (pending === undefined) {
        pending = streamCatalog(context, reporting).load();
        streams.set(key, pending);
        void forgetFailure(key, pending);
      }
      return await (signal === undefined ? pending : awaitWithSignal(pending, signal));
    },
  };
};

const groupKey = (origin: string, user: UserIdentity) =>
  JSON.stringify([origin, user.id, user.login, user.displayName]);

/** One student's group page serves every contest session of that student. */
const createGroupCache = ({ describeError, logger }: Reporting) => {
  const groups = new Map<string, SessionGroup>();
  return {
    refresh: async (instance: InstanceRef, user: UserIdentity) =>
      (await groups.get(groupKey(instance.origin, user))?.refresh()) ?? false,
    isExpired: (instance: InstanceRef, user: UserIdentity) =>
      groups.get(groupKey(instance.origin, user))?.isExpired() ?? false,
    get: (context: AdapterContext, candidates: readonly string[]): SessionGroup | undefined => {
      const user = context.user;
      if (user.displayName.trim() === "" || user.displayName === user.login) {
        return undefined;
      }
      const key = groupKey(context.instance.origin, user);
      const existing = groups.get(key);
      if (existing !== undefined) {
        return existing;
      }
      const group = loadSessionGroup({
        context: { ...context, user },
        candidates,
        describeError,
        logger,
      });
      groups.set(key, group);
      return group;
    },
  };
};

export type HseAdapter = SiteAdapter & {
  readonly catalog: NonNullable<SiteAdapter["catalog"]>;
  /** Refresh an expired group, also reporting changes from a manual retry. */
  readonly refreshGroup: (instance: InstanceRef, user: UserIdentity) => Promise<boolean>;
  readonly isGroupExpired: (instance: InstanceRef, user: UserIdentity) => boolean;
  /** The title on the course page, or `null` if the page does not list the contest. Rejects if it cannot be read. */
  readonly loadTitle: (
    ref: ContestRef,
    transport: CatalogContext["transport"],
    signal?: AbortSignal,
  ) => Promise<null | string>;
};

/** Course pages of `contest.solutions/hse/`: contest titles, the student's variant, deadlines and group results. */
export function createHseAdapter({
  describeError = describeTransportError,
  logger = defaultLogger,
  testOrigin,
}: HseAdapterOptions = {}): HseAdapter {
  const reporting = { describeError, logger };
  const titles = createTitleCache(reporting);
  const groups = createGroupCache(reporting);
  const adapter = {
    id: "hse",
    matches: ({ origin }: InstanceRef) => origin === hseOrigin || origin === testOrigin,
    catalog: (context: CatalogContext) => ({
      load: async (signal?: AbortSignal) => {
        const contests = await streamCatalog(context, reporting).load(signal);
        titles.remember(context, contests);
        return contests;
      },
    }),
    decorate: (session: ContestSession, context: AdapterContext): ContestSession => {
      const candidates = groupCandidatesFromLogin(context.user.login);
      if (candidates === null) {
        return displaySession(session);
      }
      const loadGroup = () => groups.get(context, candidates);
      return displaySession(session, decorateHomework({ session, loadGroup, logger }));
    },
  } satisfies SiteAdapter;
  return Object.assign(adapter, {
    loadTitle: async (
      { instance, contestId }: ContestRef,
      transport: CatalogContext["transport"],
      signal?: AbortSignal,
    ) => {
      if (!adapter.matches(instance)) {
        return null;
      }
      const published = await titles.load({ instance, transport }, signal);
      return published.find(({ ref }) => ref.contestId === contestId)?.title ?? null;
    },
    refreshGroup: groups.refresh,
    isGroupExpired: (instance: InstanceRef, user: UserIdentity) => groups.isExpired(instance, user),
  });
}
