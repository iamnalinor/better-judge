import type { UserIdentity } from "./models/identity.ts";
import type { ContestProvider } from "./provider.ts";
import type { InstanceRef } from "./refs.ts";
import type { ContestCatalogFeature, ContestSession } from "./session.ts";
import type { Transport } from "./transport.ts";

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
  provider: ContestProvider & { readonly transport: Transport },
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
    const session = await provider.login(ref, credentials, signal);
    const context = { transport: provider.transport, instance: ref.instance, user: session.user };
    return (
      adapters
        .filter((item) => item.matches(ref.instance))
        // eslint-disable-next-line unicorn/no-array-reduce -- Each immutable decorator consumes the session returned by its predecessor.
        .reduce((current, adapter) => adapter.decorate(current, context), session)
    );
  },
});
