import type { UserIdentity } from "./models/identity.ts";
import type { ContestProvider } from "./provider.ts";
import type { InstanceRef } from "./refs.ts";
import type { ContestCatalogFeature, ContestSession } from "./session.ts";
import type { Transport } from "./transport.ts";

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
  login: async (ref, credentials, signal) => {
    const matching = adapters.filter((adapter) => adapter.matches(ref.instance));
    const session = await provider.login(ref, credentials, signal);
    try {
      const context = { transport: provider.transport, instance: ref.instance, user: session.user };
      // eslint-disable-next-line unicorn/no-array-reduce -- Each immutable decorator consumes the session returned by its predecessor.
      return matching.reduce((current, adapter) => adapter.decorate(current, context), session);
    } catch (error) {
      await Promise.allSettled([session.logout()]);
      // eslint-disable-next-line functional/no-throw-statements -- Callers need the original decoration failure after cleanup.
      throw error;
    }
  },
});
