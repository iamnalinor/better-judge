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

import type { DeadlineStorage } from "./deadline-storage.ts";

import { displaySession } from "./display.ts";
import { groupCandidatesFromLogin } from "./group-from-login.ts";
import { decorateHomework } from "./homework-session.ts";
import {
  type CandidateBackoff,
  loadSessionGroup,
  type SessionGroup,
} from "./load-session-group.ts";
import {
  type AdapterLogger,
  type DescribeError,
  describeTransportError,
  type Reporting,
} from "./page-diagnostic.ts";
import { pageStore, type PageStore } from "./page-store.ts";
import { streamCatalog } from "./stream-catalog.ts";

export type HseAdapterOptions = {
  /** Synchronous host storage, e.g. localStorage or an extension-backed mirror. */
  readonly deadlineStorage?: DeadlineStorage;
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
  const streams = new Map<string, PageStore<readonly ContestSummary[]>>();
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
      throw state.error ?? new Error("Missing stream");
    }
    return state.value;
  };
  return { load, get };
};

const groupKey = (origin: string, user: UserIdentity) =>
  JSON.stringify([origin, user.id, user.login, user.displayName]);

const hasName = ({ displayName, login }: UserIdentity) =>
  displayName.trim() !== "" && displayName !== login;

/** One student's group page serves every contest session of that student. */
const createGroupCache = (
  { describeError, logger }: Reporting,
  notify: () => void,
  storage: DeadlineStorage | undefined,
) => {
  const groups = new Map<string, SessionGroup>();
  const backoff: CandidateBackoff = new Map();
  return {
    snapshot: (instance: InstanceRef, user: UserIdentity) =>
      groups.get(groupKey(instance.origin, user))?.snapshot(),
    refresh: async (instance: InstanceRef, user: UserIdentity) =>
      (await groups.get(groupKey(instance.origin, user))?.refresh()) ?? false,
    isExpired: (instance: InstanceRef, user: UserIdentity) =>
      groups.get(groupKey(instance.origin, user))?.isExpired() ?? false,
    get: (context: AdapterContext, candidates: readonly string[]): SessionGroup => {
      const user = context.user;
      const key = groupKey(context.instance.origin, user);
      const existing = groups.get(key);
      if (existing !== undefined) {
        return existing;
      }
      const group = loadSessionGroup(
        {
          backoff,
          context: { ...context, user },
          candidates,
          // Without a name the page can only match a login. A miss must not erase dates confirmed by name.
          storage: hasName(user) ? storage : undefined,
          describeError,
          logger,
        },
        notify,
      );
      groups.set(key, group);
      return group;
    },
  };
};

export type HseAdapter = SiteAdapter & {
  readonly catalog: NonNullable<SiteAdapter["catalog"]>;
  readonly subscribe: (listener: () => void) => () => void;
  readonly stream: (context: CatalogContext) => PageStore<readonly ContestSummary[]>;
  readonly groupSnapshot: (
    instance: InstanceRef,
    user: UserIdentity,
  ) =>
    | undefined
    | {
        readonly error?: unknown;
        readonly version: number;
        readonly confirmedAt?: number;
        readonly nextAttemptAt: number;
      };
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
  deadlineStorage,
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
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  const titles = createStreams(reporting, notify);
  const groups = createGroupCache(reporting, notify, deadlineStorage);
  const adapter = {
    id: "hse",
    matches: ({ origin }: InstanceRef) => origin === hseOrigin || origin === testOrigin,
    catalog: (context: CatalogContext) => ({
      useNativeTitleIfEmpty: true,
      load: async (signal?: AbortSignal) => await titles.load(context, signal),
    }),
    decorate: (session: ContestSession, context: AdapterContext): ContestSession => {
      const candidates = groupCandidatesFromLogin(context.user.login);
      if (candidates === null) {
        return displaySession(session);
      }
      const loadGroup = () => groups.get(context, candidates);
      return displaySession(session, decorateHomework({ session, loadGroup, logger, subscribe }));
    },
  } satisfies SiteAdapter;
  return Object.assign(adapter, {
    subscribe,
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
    groupSnapshot: groups.snapshot,
    refreshGroup: groups.refresh,
    isGroupExpired: (instance: InstanceRef, user: UserIdentity) => groups.isExpired(instance, user),
  });
}
