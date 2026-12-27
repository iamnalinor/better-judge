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

import { pageStore } from "./page-store.ts";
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
const createStreams = (reporting: Reporting, notify: () => void) => {
  const streams = new Map<string, ReturnType<typeof pageStore<readonly ContestSummary[]>>>();
  const get = (context: CatalogContext) => {
    const { origin } = context.instance;
    const existing = streams.get(origin);
    if (existing !== undefined) {
      return existing;
    }
    const catalog = streamCatalog(context, reporting);
    const store = pageStore(async () => ({ value: await catalog.load() }), notify);
    streams.set(origin, store);
    return store;
  };
  const load = async (context: CatalogContext, signal?: AbortSignal) => {
    const state = await get(context).read(signal);
    if (state.value === undefined || state.error !== undefined) {
      throw state.error;
    }
    return state.value;
  };
  return { load, get };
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
  readonly subscribe: (listener: () => void) => () => void;
  readonly stream: (context: CatalogContext) => {
    readonly snapshot: () => {
      readonly value?: readonly ContestSummary[];
      readonly error?: unknown;
      readonly version: number;
    };
    readonly read: (signal?: AbortSignal, manual?: boolean) => Promise<unknown>;
    readonly isExpired: () => boolean;
  };
  /** Refresh a group when another attempt is due. */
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
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) {
      listener();
    }
  };
  const titles = createStreams(reporting, notify);
  const groups = createGroupCache(reporting);
  const adapter = {
    id: "hse",
    matches: ({ origin }: InstanceRef) => origin === hseOrigin || origin === testOrigin,
    catalog: (context: CatalogContext) => ({
      load: async (signal?: AbortSignal) => await titles.load(context, signal),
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
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    stream: titles.get,
    loadTitle: async (
      { instance, contestId }: ContestRef,
      transport: CatalogContext["transport"],
      signal?: AbortSignal,
    ) => {
      if (!adapter.matches(instance)) {
        return null;
      }
      const published = await titles.load({ instance, transport }, signal);
      const title = published.find(({ ref }) => ref.contestId === contestId)?.title;
      return title === "" ? null : (title ?? null);
    },
    refreshGroup: groups.refresh,
    isGroupExpired: (instance: InstanceRef, user: UserIdentity) => groups.isExpired(instance, user),
  });
}
