import type { UserIdentity } from "./models/identity.ts";
import type { AccountAccess, AccountSession, ContestProvider } from "./provider.ts";
import type { ContestRef, InstanceRef } from "./refs.ts";
import type { ContestCatalogFeature, ContestSession } from "./session.ts";
import type { Transport } from "./transport.ts";

/**
Extends a session with overrides while preserving every live getter on `base` (such as
`user`, `protocolDepth`, `standings`, `clars`, `deadlines`, and `runTest`).
Always prefer this over `{ ...session, ...overrides }` inside site adapters.
*/
export const extendSession = (
  base: ContestSession,
  overrides: Partial<ContestSession>,
): ContestSession =>
  Object.create(base, Object.getOwnPropertyDescriptors(overrides)) as ContestSession;

/** Adapters share an anonymous transport so their requests carry no provider session credentials. */
export type AdaptableProvider = ContestProvider & { readonly transport: Transport };

export type CatalogContext = { readonly transport: Transport; readonly instance: InstanceRef };
export type AdapterContext = CatalogContext & { readonly user: UserIdentity };

export type SiteAdapter = {
  readonly id: string;
  readonly matches: (instance: InstanceRef) => boolean;
  readonly catalog?: (context: CatalogContext) => ContestCatalogFeature;
  readonly decorate: (session: ContestSession, context: AdapterContext) => ContestSession;
};

const decorateSession = async (
  provider: AdaptableProvider,
  matching: readonly SiteAdapter[],
  session: ContestSession,
): Promise<ContestSession> => {
  const { instance } = session.ref;
  try {
    const context = {
      transport: provider.transport,
      instance,
      get user() {
        return session.user;
      },
    };
    // eslint-disable-next-line unicorn/no-array-reduce -- Each immutable decorator consumes the session returned by its predecessor.
    return matching.reduce((current, adapter) => adapter.decorate(current, context), session);
  } catch (error) {
    await Promise.allSettled([session.logout()]);
    // eslint-disable-next-line functional/no-throw-statements -- Callers need the original decoration failure after cleanup.
    throw error;
  }
};

/** The site lists the contests of its courses. Whoever takes none of them sees all their contests. */
const accountCatalog = (
  native: ContestCatalogFeature,
  published: ContestCatalogFeature,
): ContestCatalogFeature => ({
  load: async (signal) => {
    const [accessible, listing] = await Promise.all([native.load(signal), published.load(signal)]);
    const byId = new Map(accessible.map((contest) => [contest.ref.contestId, contest]));
    const publishedById = new Map(listing.map((contest) => [contest.ref.contestId, contest]));
    const matching = [...publishedById.values()]
      .map((contest) => {
        const match = byId.get(contest.ref.contestId);
        return match === undefined
          ? undefined
          : {
              ...match,
              ...contest,
              title:
                published.useNativeTitleIfEmpty === true && contest.title === ""
                  ? match.title
                  : contest.title,
              ref: match.ref,
            };
      })
      .filter((contest) => contest !== undefined);
    return matching.length === 0 ? accessible : matching;
  },
});

const adaptAccount = (
  provider: AdaptableProvider,
  adapters: readonly SiteAdapter[],
  access: AccountAccess,
): AccountAccess => {
  const adapt = (
    instance: InstanceRef,
    matching: readonly SiteAdapter[],
    account: AccountSession,
  ): AccountSession => {
    const catalog = matching.find((adapter) => adapter.catalog !== undefined)?.catalog;
    return {
      ...account,
      get user() {
        return account.user;
      },
      catalog:
        catalog === undefined
          ? account.catalog
          : {
              load: async (signal) =>
                await accountCatalog(
                  account.catalog,
                  catalog({ transport: provider.transport, instance }),
                ).load(signal),
            },
      enter: async (id, options) =>
        await decorateSession(provider, matching, await account.enter(id, options)),
    };
  };
  const restore = access.restore;
  return {
    login: async (instance, credentials, signal) => {
      const matching = adapters.filter((adapter) => adapter.matches(instance));
      return adapt(instance, matching, await access.login(instance, credentials, signal));
    },
    ...(restore !== undefined && {
      restore: async (instance: InstanceRef, signal?: AbortSignal) => {
        const matching = adapters.filter((adapter) => adapter.matches(instance));
        const account = await restore(instance, signal);
        return account === undefined ? undefined : adapt(instance, matching, account);
      },
    }),
  };
};

/** The first matching catalog wins. Session decorators compose from left to right. */
export const withAdapters = (
  provider: AdaptableProvider,
  adapters: readonly SiteAdapter[],
): ContestProvider => ({
  kind: provider.kind,
  contestInfo: async (ref, signal) => await provider.contestInfo(ref, signal),
  probe: async (instance, signal) => await provider.probe(instance, signal),
  ...((provider.catalog !== undefined ||
    adapters.some((adapter) => adapter.catalog !== undefined)) && {
    catalog: async (instance: InstanceRef, signal?: AbortSignal) => {
      const adapter = adapters.find((item) => item.catalog !== undefined && item.matches(instance));
      return (
        adapter?.catalog?.({ transport: provider.transport, instance }) ??
        (await provider.catalog?.(instance, signal))
      );
    },
  }),
  ...(provider.account !== undefined && {
    account: adaptAccount(provider, adapters, provider.account),
  }),
  login: async (ref, credentials, signal) => {
    const matching = adapters.filter((adapter) => adapter.matches(ref.instance));
    return await decorateSession(
      provider,
      matching,
      await provider.login(ref, credentials, signal),
    );
  },
  ...(provider.restore !== undefined && {
    restore: async (ref: ContestRef, signal?: AbortSignal) => {
      const restored = await provider.restore?.(ref, signal);
      if (restored === undefined) {
        return;
      }
      const matching = adapters.filter((adapter) => adapter.matches(ref.instance));
      return await decorateSession(provider, matching, restored);
    },
  }),
});
