import { afterEach, describe, expect, it, vi } from "vitest";

import { passwordCredentialStore } from "@better-judge/auth";
import { providerError } from "@better-judge/contract";

import { createCapturingLogger } from "./support/capturing-logger.ts";
import {
  installPasswordManager,
  type PasswordManagerBehaviour,
  SavedPassword,
} from "./support/fake-password-manager.ts";

const PASSWORD = "correct horse battery staple";

describe("passwordCredentialStore", () => {
  type GetOverride = NonNullable<PasswordManagerBehaviour["get"]>;

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("asks for the stored password with optional mediation and the caller's signal", async () => {
    const manager = installPasswordManager({ saved: { login: "alice", password: PASSWORD } });
    const store = passwordCredentialStore();
    const controller = new AbortController();

    expect(await store.get(controller.signal)).toEqual({ login: "alice", password: PASSWORD });
    expect(manager.gets).toEqual([
      { mediation: "optional", password: true, signal: controller.signal },
    ]);
  });

  it("does not offer a password when the save was already cancelled", async () => {
    const manager = installPasswordManager();
    const reason = new DOMException("Cancelled", "AbortError");

    await expect(
      passwordCredentialStore().store(
        { login: "alice", password: PASSWORD },
        AbortSignal.abort(reason),
      ),
    ).rejects.toBe(reason);

    expect(manager.stores).toHaveLength(0);
  });

  it("waits for explicit logout before requesting a saved password again", async () => {
    const pending = Promise.withResolvers<undefined>();
    const manager = installPasswordManager({
      preventSilentAccess: async () => {
        await pending.promise;
      },
    });
    const store = passwordCredentialStore();
    const logout = store.preventSilentAccess();
    const next = store.get();
    expect(manager.gets).toHaveLength(0);
    pending.resolve(undefined);
    await Promise.all([logout, next]);
    expect(manager.gets).toEqual([{ password: true, mediation: "optional" }]);
  });

  it("omits the signal when the caller gave none", async () => {
    const manager = installPasswordManager();
    await passwordCredentialStore().get();
    expect(manager.gets).toEqual([{ mediation: "optional", password: true }]);
  });

  it("treats nothing saved, another credential type and an incomplete pair as no password", async () => {
    installPasswordManager({
      get: vi
        .fn<GetOverride>()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: "key-1", type: "public-key" })
        .mockResolvedValueOnce(new SavedPassword({ id: "alice", password: "" }))
        .mockResolvedValueOnce(new SavedPassword({ id: "", password: PASSWORD })),
    });
    const store = passwordCredentialStore();

    const results = await Promise.all([store.get(), store.get(), store.get(), store.get()]);
    expect(results).toEqual([null, null, null, null]);
  });

  it("degrades to a silent no-op where the platform has no PasswordCredential", async () => {
    const manager = installPasswordManager({ withoutPasswordCredential: true });
    const store = passwordCredentialStore();

    expect(await store.get()).toBeNull();
    await expect(store.store({ login: "alice", password: PASSWORD })).resolves.toBeUndefined();
    await expect(store.preventSilentAccess()).resolves.toBeUndefined();
    expect(manager.gets).toEqual([]);
    expect(manager.stores).toEqual([]);
    expect(manager.preventSilentAccess).toEqual([]);
  });

  it("stays silent in an insecure context even when the API is present", async () => {
    const manager = installPasswordManager();
    vi.stubGlobal("isSecureContext", false);
    const store = passwordCredentialStore();

    expect(await store.get()).toBeNull();
    await store.store({ login: "alice", password: PASSWORD });
    await store.preventSilentAccess();
    expect(manager.gets).toEqual([]);
    expect(manager.stores).toEqual([]);
    expect(manager.preventSilentAccess).toEqual([]);
  });

  it("offers the password under its login as the credential id and never prevents silent access on its own", async () => {
    const manager = installPasswordManager();
    const store = passwordCredentialStore();
    const controller = new AbortController();

    await store.store({ login: "alice", password: PASSWORD }, controller.signal);
    expect(manager.stores).toEqual([new SavedPassword({ id: "alice", password: PASSWORD })]);
    await store.get();
    expect(manager.preventSilentAccess).toEqual([]);
  });

  it("forwards an explicit request to prevent silent access together with its signal", async () => {
    const manager = installPasswordManager();
    const controller = new AbortController();

    await passwordCredentialStore().preventSilentAccess(controller.signal);
    await passwordCredentialStore().preventSilentAccess();
    expect(manager.preventSilentAccess).toEqual([controller.signal, undefined]);
  });

  it("logs a refusal by error class only and still resolves", async () => {
    const logger = createCapturingLogger();
    installPasswordManager({
      get: vi
        .fn<GetOverride>()
        .mockRejectedValue(new DOMException("Policy blocked the request", "NotAllowedError")),
      preventSilentAccess: vi
        .fn()
        .mockRejectedValue(new DOMException("Blocked by policy", "SecurityError")),
      store: vi
        .fn()
        .mockRejectedValue(new DOMException("Declined by the user", "InvalidStateError")),
    });
    const store = passwordCredentialStore({ logger });

    expect(await store.get()).toBeNull();
    await expect(store.store({ login: "alice", password: PASSWORD })).resolves.toBeUndefined();
    await expect(store.preventSilentAccess()).resolves.toBeUndefined();
    const log = logger.text();
    expect(log).toContain("NotAllowedError");
    expect(log).toContain("SecurityError");
    expect(log).toContain("InvalidStateError");
    expect(log).not.toContain("Policy blocked the request");
    expect(log).not.toContain("Blocked by policy");
    expect(log).not.toContain(PASSWORD);
  });

  it("propagates a cancellation instead of reporting it as a refusal", async () => {
    const logger = createCapturingLogger();
    const reason = providerError({ kind: "sessionExpired", retryable: false }, null);
    const controller = new AbortController();
    const abortAndFail = (): never => {
      controller.abort(reason);
      throw new DOMException("The operation was aborted", "AbortError");
    };
    installPasswordManager({ get: abortAndFail, store: abortAndFail });
    const store = passwordCredentialStore({ logger });

    await expect(store.get(controller.signal)).rejects.toBe(reason);
    controller.abort(reason);
    await expect(
      store.store({ login: "alice", password: PASSWORD }, controller.signal),
    ).rejects.toBe(reason);
    expect(logger.text()).toBe("");
  });
});
