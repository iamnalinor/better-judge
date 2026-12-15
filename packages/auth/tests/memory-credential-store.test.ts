import { afterEach, describe, expect, it, vi } from "vitest";

import { noopCredentialStore } from "@better-judge/auth";

const PASSWORD = "correct horse battery staple";

describe("noopCredentialStore", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("never keeps or returns a password, even after one is stored", async () => {
    const store = noopCredentialStore();

    expect(await store.get()).toBeNull();
    await store.store({ login: "alice", password: PASSWORD });
    expect(await store.get()).toBeNull();
    await expect(store.preventSilentAccess()).resolves.toBeUndefined();
  });

  it("works without any password-manager globals", async () => {
    vi.stubGlobal("PasswordCredential", undefined);
    vi.stubGlobal("isSecureContext", undefined);
    vi.stubGlobal("navigator", undefined);
    const store = noopCredentialStore();

    expect(await store.get()).toBeNull();
    await expect(store.store({ login: "alice", password: PASSWORD })).resolves.toBeUndefined();
    await expect(store.preventSilentAccess()).resolves.toBeUndefined();
  });
});
