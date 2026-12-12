import { expect, it, vi } from "vitest";

import type { AccountSession } from "@better-judge/contract";

import { createContestApp } from "@better-judge/ui";

import { createMockCredentialStore } from "./support/mock-credentials.ts";
import { createMockProvider, TEST_INSTANCE, TEST_USER } from "./support/mock-provider.ts";

it("discards a late account after logout and accepts only the new account", async () => {
  const pending = Promise.withResolvers<AccountSession>();
  const user = { id: "ada", login: "ada", displayName: "Ada" };
  const logout = vi.fn<AccountSession["logout"]>().mockResolvedValue(undefined);
  const old = {
    user: TEST_USER,
    catalog: { load: vi.fn() },
    enter: vi.fn(),
    logout,
  };
  const login = vi
    .fn()
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValue({ ...old, user });
  const provider = { ...createMockProvider(), account: { login } };
  const app = createContestApp({ provider, instance: TEST_INSTANCE });
  const first = app.account?.login({ login: TEST_USER.login, password: "example" });
  await app.logoutAll();
  await app.account?.login({ login: user.login, password: "example" });
  pending.resolve(old);

  await expect(first).rejects.toMatchObject({ name: "AbortError" });
  expect(app.account?.getUser()).toBe(user);
  expect(logout).toHaveBeenCalledOnce();
  app.dispose();
});

it("prevents silent sign-in before account removal can reopen the login page", async () => {
  const credentials = createMockCredentialStore();
  const closing = Promise.withResolvers<undefined>();
  const session: AccountSession = {
    user: TEST_USER,
    catalog: { load: vi.fn() },
    enter: vi.fn(),
    logout: () => closing.promise,
  };
  const provider = { ...createMockProvider(), account: { login: () => Promise.resolve(session) } };
  const app = createContestApp({ provider, instance: TEST_INSTANCE, credentials });
  await app.account?.login({ login: TEST_USER.login, password: "example" });
  expect(credentials.preventSilentAccess).not.toHaveBeenCalled();
  const detached = vi.fn();
  app.account?.subscribe(detached);
  const logout = app.logoutAll();
  expect(credentials.preventSilentAccess).toHaveBeenCalledBefore(detached);
  closing.resolve(undefined);
  await logout;
  expect(credentials.preventSilentAccess).toHaveBeenCalledOnce();
  app.dispose();
});
