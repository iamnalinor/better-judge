import { describe, expect, it, vi } from "vitest";

import {
  capabilitiesOf,
  type CatalogContext,
  type ContestCatalogFeature,
  type ContestProvider,
  type ContestSession,
  type SiteAdapter,
  type Transport,
  withAdapters,
} from "@better-judge/contract";

const instance = { origin: "https://example.test", entryPath: "/judge" };
const other = { ...instance, entryPath: "/archive" };
const ref = { instance, contestId: "practice" };
const user = { id: "ada", login: "ada", displayName: "Ada" };
const session: ContestSession = Object.freeze({
  ref,
  user,
  protocolDepth: "verdict",
  status: vi.fn<ContestSession["status"]>(),
  problem: vi.fn<ContestSession["problem"]>(),
  statement: vi.fn<ContestSession["statement"]>(),
  attachment: vi.fn<ContestSession["attachment"]>(),
  submit: vi.fn<ContestSession["submit"]>(),
  runs: vi.fn<ContestSession["runs"]>(),
  run: vi.fn<ContestSession["run"]>(),
  logout: vi.fn<ContestSession["logout"]>(),
});
const transport: Transport = { kind: "fetch", send: vi.fn<Transport["send"]>() };

describe("capabilitiesOf", () => {
  it("reports only the current session's features", () => {
    const baseline = {
      protocolDepth: "verdict",
      standings: false,
      customRun: false,
      clars: false,
      deadlines: false,
      variantFilter: false,
      runTest: false,
    };
    const customRun = { submit: vi.fn(), result: vi.fn() };
    expect(capabilitiesOf(session)).toEqual(baseline);
    expect(capabilitiesOf({ ...session, customRun, deadlines: { load: vi.fn() } })).toEqual({
      ...baseline,
      customRun: true,
      deadlines: true,
    });
    expect(
      capabilitiesOf({
        ...session,
        protocolDepth: "testData",
        standings: { load: vi.fn() },
        clars: { list: vi.fn(), read: vi.fn() },
        variant: { load: vi.fn() },
        runTest: vi.fn(),
      }),
    ).toEqual({
      ...baseline,
      protocolDepth: "testData",
      standings: true,
      clars: true,
      variantFilter: true,
      runTest: true,
    });
  });
});

const nativeCatalog: ContestCatalogFeature = { load: vi.fn() };
const base = {
  kind: "memory",
  transport,
  probe: vi.fn<ContestProvider["probe"]>().mockResolvedValue({ instance }),
  catalog: vi.fn<NonNullable<ContestProvider["catalog"]>>().mockResolvedValue(nativeCatalog),
  contestInfo: vi.fn<ContestProvider["contestInfo"]>(),
  login: vi.fn<ContestProvider["login"]>().mockResolvedValue(session),
};

const adapter: SiteAdapter = {
  id: "practice",
  matches: (address) => address.entryPath === instance.entryPath,
  decorate: (current) => current,
};

describe("withAdapters", () => {
  it("selects the first matching catalog before login and preserves other instances", async () => {
    const catalog = { load: vi.fn() };
    const createCatalog = vi.fn<(context: CatalogContext) => ContestCatalogFeature>(() => catalog);
    const later = vi.fn(() => nativeCatalog);
    const signal = new AbortController().signal;
    const provider = withAdapters(base, [
      adapter,
      { ...adapter, catalog: createCatalog },
      { ...adapter, catalog: later },
    ]);
    expect(await provider.catalog?.(instance, signal)).toBe(catalog);
    expect(createCatalog).toHaveBeenCalledExactlyOnceWith({ instance, transport });
    expect(later).not.toHaveBeenCalled();
    expect(base.catalog).not.toHaveBeenCalled();
    expect(await provider.catalog?.(other, signal)).toBe(nativeCatalog);
    expect(await provider.catalog?.(instance)).toBe(catalog);
    expect(base.catalog).toHaveBeenCalledExactlyOnceWith(other, signal);
    expect(base.login).not.toHaveBeenCalled();
  });

  it("preserves absence when neither side has a catalog", async () => {
    const { catalog: _catalog, ...withoutCatalog } = base;
    expect(withAdapters(withoutCatalog, [adapter])).not.toHaveProperty("catalog");
    const provider = withAdapters(withoutCatalog, [{ ...adapter, catalog: () => nativeCatalog }]);
    expect(await provider.catalog?.(other)).toBeUndefined();
    expect(await provider.catalog?.(instance)).toBe(nativeCatalog);
  });

  it("composes matching decorators in order without changing the base session", async () => {
    const deadlines = { load: vi.fn() };
    const variant = { load: vi.fn() };
    const skip = vi.fn(adapter.decorate);
    const next = vi.fn<SiteAdapter["decorate"]>((current) => ({ ...current, variant }));
    const provider = withAdapters(base, [
      { ...adapter, decorate: (current) => ({ ...current, deadlines }) },
      { ...adapter, matches: () => false, decorate: skip },
      { ...adapter, decorate: next },
    ]);
    const signal = new AbortController().signal;
    const credentials = { login: "ada", password: "example" };
    const decorated = await provider.login(ref, credentials, signal);
    expect(base.login).toHaveBeenCalledWith(ref, credentials, signal);
    expect(next).toHaveBeenCalledExactlyOnceWith(
      { ...session, deadlines },
      { instance, transport, user },
    );
    expect(decorated).toEqual({ ...session, deadlines, variant });
    expect(session).not.toHaveProperty("deadlines");
    expect(skip).not.toHaveBeenCalled();
    expect(await provider.login({ ...ref, instance: other })).toBe(session);
  });
});
