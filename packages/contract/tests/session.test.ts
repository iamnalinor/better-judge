import { describe, expect, it, vi } from "vitest";

import {
  type Capabilities,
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
const credentials = { login: "ada", password: "example" };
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
  it("projects compiler options only for sessions that publish them", () => {
    const load = vi.fn();
    expect(capabilitiesOf(session).compilerOptions).toBe(false);
    expect(capabilitiesOf({ ...session, compilerOptions: { load } })).toEqual({
      ...capabilitiesOf(session),
      compilerOptions: true,
    });
    expect(load).not.toHaveBeenCalled();
  });

  it("reports only the current session's features", () => {
    const baseline: Capabilities = {
      protocolDepth: "verdict",
      standings: false,
      customRun: false,
      clars: false,
      deadlines: false,
      compilerOptions: false,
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
  it("checks all matchers before opening a session", async () => {
    const error = new Error("matcher failed");
    const login = vi.fn(base.login);
    const provider = withAdapters({ ...base, login }, [
      adapter,
      {
        ...adapter,
        matches: () => {
          throw error;
        },
      },
    ]);
    await expect(provider.login(ref, credentials)).rejects.toBe(error);
    expect(login).not.toHaveBeenCalled();
  });

  it("logs out once and preserves the decoration error even when logout rejects", async () => {
    const error = new Error("decoration failed");
    const logout = vi.fn<ContestSession["logout"]>().mockRejectedValue(new Error("logout failed"));
    const login = vi.fn<ContestProvider["login"]>().mockResolvedValue({ ...session, logout });
    const provider = withAdapters({ ...base, login }, [
      {
        ...adapter,
        decorate: () => {
          throw error;
        },
      },
    ]);
    await expect(provider.login(ref, credentials)).rejects.toBe(error);
    expect(logout).toHaveBeenCalledExactlyOnceWith();
  });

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
    const decorated = await provider.login(ref, credentials, signal);
    expect(base.login).toHaveBeenCalledWith(ref, credentials, signal);
    expect(next).toHaveBeenCalledExactlyOnceWith(
      { ...session, deadlines },
      { instance, transport, user },
    );
    expect(decorated).toEqual({ ...session, deadlines, variant });
    expect(session).not.toHaveProperty("deadlines");
    expect(skip).not.toHaveBeenCalled();
    expect(await provider.login({ ...ref, instance: other }, credentials)).toBe(session);
  });
});

it("intersects an account catalog with the matching site publication before opening sessions", async () => {
  const extra = { instance, contestId: "private" };
  const accessible = [
    { ref, title: "Native" },
    { ref: extra, title: "Private" },
  ];
  const published = [
    { ref, title: "Published" },
    { ref: { instance, contestId: "unregistered" }, title: "Unregistered" },
  ];
  const enter = vi.fn().mockResolvedValue(session);
  const login = vi.fn().mockResolvedValue({
    user,
    catalog: { load: vi.fn<ContestCatalogFeature["load"]>().mockResolvedValue(accessible) },
    enter,
    logout: vi.fn(),
  });
  let shouldUseNativeTitle = false;
  const decorate = vi.fn(adapter.decorate);
  const provider = withAdapters({ ...base, account: { login } }, [
    {
      ...adapter,
      catalog: () => ({
        useNativeTitleIfEmpty: shouldUseNativeTitle,
        load: vi.fn<ContestCatalogFeature["load"]>().mockResolvedValue(published),
      }),
      decorate,
    },
  ]);

  const account = await provider.account?.login(instance, credentials);
  await expect(account?.catalog.load()).resolves.toEqual([{ ref, title: "Published" }]);
  expect(enter).not.toHaveBeenCalled();
  await account?.enter(ref.contestId);
  expect(decorate).toHaveBeenCalledOnce();
  published[0] = { ref, title: "" };
  await expect(account?.catalog.load()).resolves.toEqual([{ ref, title: "" }]);
  shouldUseNativeTitle = true;
  await expect(account?.catalog.load()).resolves.toEqual([{ ref, title: "Native" }]);
  published.shift();
  await expect(account?.catalog.load()).resolves.toEqual(accessible);
  const unmatched = await provider.account?.login(other, credentials);
  await expect(unmatched?.catalog.load()).resolves.toEqual(accessible);
});
